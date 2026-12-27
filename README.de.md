<p align="center"><sub><a href="README.md">English</a> · <a href="README.zh-CN.md">中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.fr.md">Français</a> · <strong>Deutsch</strong></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · Open-Source-KI für den Desktop">
</p>

<h3 align="center">Open-Source-KI für den Desktop</h3>

<p align="center">Nutze das Modell deiner Wahl für Sprachchats, die Suche in früheren Gesprächen und die Arbeit mit lokalen Dateien.</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#schnellstart">Start</a> · <a href="docs/README.md">Handbuch</a> · <a href="#ergebnisse">Tests</a> · <a href="#mitwirken">Mitmachen</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-en-still.webp">
    <img src="docs/assets/home/chat-en.webp" width="660" alt="AILIS vergleicht zwei Zeitpläne und erklärt, warum die Demo vom 14. auf den 16. Mai verschoben wurde.">
  </picture>
  <br><em>Beispielgespräch in AILIS 1.8 mit englischer Oberfläche</em>
</p>

## Schnellstart

1. Wähle oben dein Betriebssystem. Auf der [Downloadseite](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2) findest du auch die portable Version, DEB- und ZIP-Dateien sowie SHA-256-Prüfsummen.
2. Öffne die Einstellungen über das Symbol im Infobereich. [Verbinde ein Modell](docs/guide/configuration.md), teste die Verbindung und wähle einen vertrauenswürdigen Arbeitsordner.
3. Doppelklicke auf die Live2D-Figur, um den Chat zu öffnen.

Whisper Small ist für die lokale Spracherkennung enthalten. Online-Modelle und externe Sprachausgabe benötigen eine Internetverbindung und können Kosten verursachen. Dein Modellanbieter kann Nachrichten, Anhänge und Werkzeugausgaben erhalten. [Erster Start](docs/guide/desktop.md) · [Versionshinweise](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>Beispiel: Zwei Zeitpläne vergleichen</strong></summary>

Sende die Nachrichten nacheinander im selben Chat.

```text
Entwurf: Demo am 14. Mai, Start am 30. Mai.
Neue Version: Demo am 16. Mai, Start am 30. Mai.
Wir brauchen zwei weitere Tage für Tastaturtests.
Was hat sich am Terminplan geändert?
```

```text
Warum die Änderung? Schreib zwei Sätze fürs Team, ohne sie abzuschicken.
```

Oder hänge zwei Dateien an und frage:

> Vergleiche die beiden Zeitpläne. Zitiere nur die Stellen, an denen sich ein Datum geändert hat. Lass beide Dateien unverändert.

</details>

## Funktionen

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="AILIS winkt, denkt nach und gähnt.">
  </picture>
  <br><sub>Drei Ausschnitte aus den integrierten Live2D-Animationen. Die Hintergründe wurden für die Demo gestaltet.</sub>
</p>

**Stimme und Mimik.** Du hörst eine kurze Antwort und kannst den vollständigen Text im Chat lesen. Die Live2D-Figur R12 hat 21 Bewegungen und 17 Gesichtsausdrücke. Ihre Lippen bewegen sich passend zum Ton.

**Gedächtnis.** AILIS fasst lange Gespräche zusammen und kann frühere Nachrichten nachschlagen. Während einer Aufgabe kannst du Rückfragen beantworten und deine Wünsche ergänzen.

**Werkzeuge.** Bei kompatiblen Codex-Verbindungen lädt das V3-Protokoll bei Bedarf weitere Werkzeuge. AILIS prüft Berechtigungen lokal. In Agent Lab kannst du einzelne Aufrufe nachvollziehen. [So funktioniert der Agent](docs/design/agent-runtime.md)

## Ergebnisse

Die Werte stammen aus einzelnen Projektläufen. Für offizielle Ranglisten und die Prüfung der Installationspakete gelten eigene Verfahren.

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA: 126 automatische Treffer (76,36 %). Bei der Offline-Prüfung der gespeicherten Antworten erkannte Codex 21 weitere an (schraffiert).<br>\* Terminal-Bench umfasst 78 von 89 Aufgaben. Agents’ Last Exam zeigt die mittlere Punktzahl, keine Erfolgsquote.

<details>
<summary><strong>Ergebnisse, Bewertungsverfahren und Berichte anzeigen</strong></summary>

| Test | Ergebnis | Umfang |
| --- | ---: | --- |
| [GAIA](docs/evaluation.md) | **89,09 %** | 126 automatische Treffer, nach Offline-Prüfung der Antworten durch Codex insgesamt 147 von 165 richtig |
| [LoCoMo](docs/evaluation-locomo-20261218.md) | **85,39 %** | 1.315 von 1.540 regulären Fragen richtig, blind bewertet |
| [Terminal-Bench 2.1](README.md#how-does-the-agent-perform) | **89,74 %** | 70 von 78 Aufgaben bestanden. 11 der 89 Aufgaben wurden aus Sicherheitsgründen ausgeschlossen. |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49,35/100** | Durchschnittliche Punktzahl für 98 Docker-Aufgaben einschließlich Teilpunkten |

</details>

## Mitwirken

Die [Entwicklungsanleitung](docs/engineering/development.md) beschreibt den lokalen Build und die Tests. Lies vor einem Pull Request die [Hinweise für Beiträge](CONTRIBUTING.md).

[Offene Issues](https://github.com/haowenGuo/AILIS/issues) · [Fehler melden](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [Funktion vorschlagen](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## Lizenz

Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Für die Charaktergrafiken und Live2D Cubism gelten die [gesonderten Lizenzhinweise](installer/R12-THIRD-PARTY-NOTICES.txt).
