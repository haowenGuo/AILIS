# AILIS

Der [Release-Kandidat 1.7.0](docs/releases/v1.7.0.md) ergänzt editierbare TypeScript-Vorlagen für die Oberfläche und den Hintergrunddienst. Die lokale Spracherkennung mit Whisper Small bleibt enthalten.

AILIS ist eine Desktop-Anwendung für Text- und Sprachdialoge, Aufgaben mit Werkzeugen, dauerhaften Kontext und den R12-Live2D-Avatar.

## Starten

Im Stammverzeichnis des Repositorys mit pnpm 10.33.0:

```powershell
pnpm install --frozen-lockfile
pnpm desktop:dev
```

Konfigurieren Sie einen Modelldienst im Kontrollfenster. Sprache, Bildverarbeitung und externe Werkzeuge benötigen eigene Einstellungen und Abhängigkeiten.

[Chinesisches Handbuch](docs/README.md) · [English](README.md) · [Mitwirken](CONTRIBUTING.md) · [Lizenz](LICENSE)

Das ausführliche technische Handbuch wird zentral auf Chinesisch gepflegt. Für externe Modelle und Ressourcen gelten eigene Nutzungsbedingungen.
