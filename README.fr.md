# AILIS

La [version candidate 1.7.0](docs/releases/v1.7.0.md) ajoute des modèles TypeScript modifiables pour l’interface et le service en arrière-plan. La reconnaissance vocale Whisper Small reste disponible hors ligne.

AILIS est une application de bureau proposant des échanges texte et voix, des tâches avec outils, un contexte persistant et un avatar Live2D R12.

## Démarrer

Depuis la racine du dépôt, avec pnpm 10.33.0 :

```powershell
pnpm install --frozen-lockfile
pnpm desktop:dev
```

Configurez un service de modèle dans le panneau de contrôle. La voix, la vision et les outils externes nécessitent leurs propres paramètres et dépendances.

[Manuel en chinois](docs/README.md) · [English](README.md) · [Contribuer](CONTRIBUTING.md) · [Licence](LICENSE)

Le manuel technique détaillé est centralisé en chinois. Les modèles et ressources externes conservent leurs conditions respectives.
