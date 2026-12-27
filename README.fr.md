<p align="center"><sub><a href="README.md">English</a> · <a href="README.zh-CN.md">中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <strong>Français</strong> · <a href="README.de.md">Deutsch</a></sub></p>

<p align="center">
  <img src="docs/assets/home/ailis.webp" width="100%" alt="AILIS · Compagnon IA open source pour ordinateur">
</p>

<h3 align="center">Assistant IA open source pour ordinateur</h3>

<p align="center">Choisissez votre modèle pour dialoguer à voix haute, retrouver une conversation ou travailler sur vos fichiers.</p>

<p align="center">
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-Setup-1.8.2-win-x64.exe"><img src="docs/assets/home/windows.svg" width="136" alt="Windows x64 · Setup"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-arm64.dmg"><img src="docs/assets/home/mac-arm64.svg" width="136" alt="macOS Apple Silicon"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-mac-x64.dmg"><img src="docs/assets/home/mac-x64.svg" width="136" alt="macOS Intel"></a>
  <a href="https://github.com/haowenGuo/AILIS/releases/download/v1.8.2/AILIS-1.8.2-linux-x86_64.AppImage"><img src="docs/assets/home/linux.svg" width="136" alt="Linux x64 · AppImage"></a>
</p>

<p align="center"><a href="https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2"><strong>v1.8.2</strong></a> · <a href="#démarrage-rapide">Démarrer</a> · <a href="docs/README.md">Guide</a> · <a href="#résultats-du-projet">Résultats</a> · <a href="#contribuer">Contribuer</a></p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/chat-en-still.webp">
    <img src="docs/assets/home/chat-en.webp" width="660" alt="AILIS compare deux plannings et explique pourquoi la démo est passée du 14 au 16 mai.">
  </picture>
  <br><em>Exemple de conversation dans AILIS 1.8, avec l’interface en anglais</em>
</p>

## Démarrage rapide

1. Choisissez votre système ci-dessus. Vous trouverez aussi la version portable, les archives ZIP, le paquet DEB et les empreintes SHA-256 sur la [page de téléchargement](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2).
2. Ouvrez le panneau de configuration depuis la zone de notification. [Connectez un modèle](docs/guide/configuration.md), vérifiez la connexion et choisissez un dossier de travail de confiance.
3. Double-cliquez sur le personnage Live2D pour ouvrir la conversation.

Whisper Small assure la transcription locale. Les modèles en ligne et la synthèse vocale à distance nécessitent une connexion et peuvent entraîner des frais. Le fournisseur du modèle peut recevoir les messages, les pièces jointes et les résultats des outils. [Premier démarrage](docs/guide/desktop.md) · [Notes de version](https://github.com/haowenGuo/AILIS/releases/tag/v1.8.2)

<details>
<summary><strong>Exemple : comparer deux plannings</strong></summary>

Envoyez ces messages dans la même conversation, l’un après l’autre.

```text
Version 1 : démo le 14 mai, lancement le 30 mai.
Version 2 : démo le 16 mai, lancement le 30 mai.
Il nous faut deux jours de plus pour les tests au clavier.
Quelle date a changé ?
```

```text
Pourquoi ce changement ? Rédige deux phrases pour l’équipe, sans les envoyer.
```

Vous pouvez aussi joindre deux documents et demander :

> Compare les deux plannings. Cite uniquement les passages où la date a changé. Garde les deux fichiers intacts.

</details>

## Fonctionnalités

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/home/moments-still.webp">
    <img src="docs/assets/home/moments.webp" width="100%" alt="AILIS salue, réfléchit et bâille.">
  </picture>
  <br><sub>Extraits de trois animations Live2D intégrées, sur des décors créés pour la démo.</sub>
</p>

**Voix et expressions.** Écoutez une réponse courte et retrouvez le texte complet dans la conversation. Le personnage Live2D R12 dispose de 21 mouvements et de 17 expressions. Ses lèvres suivent le son.

**Mémoire.** AILIS résume les longues conversations et peut retrouver un échange passé. Vous pouvez préciser votre demande pendant une tâche.

**Outils.** Le protocole V3 charge les outils à la demande sur les connexions Codex compatibles. AILIS vérifie les autorisations en local. Agent Lab permet de consulter les appels aux outils. [Fonctionnement de l’agent](docs/design/agent-runtime.md)

## Résultats du projet

Ces mesures portent sur des essais distincts de l’agent. Les classements officiels et les tests des paquets d’installation suivent leurs propres protocoles.

<img src="docs/assets/home/evaluations.svg" width="100%" alt="GAIA 147 / 165 (89.09%); LoCoMo 1315 / 1540 (85.39%); Terminal-Bench 2.1 70 / 78 (89.74%); Agents’ Last Exam 49.35 / 100 (n = 98).">

GAIA : 126 réponses reconnues automatiquement (76,36 %) et 21 autres après réexamen hors ligne par Codex (hachures).<br>\* Terminal-Bench porte sur 78 des 89 tâches. Agents’ Last Exam indique une récompense moyenne, pas un taux de réussite.

<details>
<summary><strong>Détail des résultats, méthodes et rapports</strong></summary>

| Évaluation | Résultat | Périmètre |
| --- | ---: | --- |
| [GAIA](docs/evaluation.md) | **89,09 %** | 126 réponses correctes au contrôle automatique, puis 147 sur 165 après relecture hors ligne par Codex |
| [LoCoMo](docs/evaluation-locomo-20261218.md) | **85,39 %** | 1 315 réponses correctes sur 1 540 questions standard, évaluation en aveugle |
| [Terminal-Bench 2.1](README.md#how-does-the-agent-perform) | **89,74 %** | 70 succès sur 78 tâches après exclusion de 11 des 89 tâches pour des raisons de sécurité |
| [Agents’ Last Exam](docs/evaluation-ale-20261012.md) | **49,35/100** | Récompense moyenne sur 98 tâches Docker, points partiels compris |

</details>

## Contribuer

Le [guide de développement](docs/engineering/development.md) explique comment compiler et tester AILIS. Consultez le [guide de contribution](CONTRIBUTING.md) avant de soumettre une pull request.

[Tickets ouverts](https://github.com/haowenGuo/AILIS/issues) · [Signaler un bug](https://github.com/haowenGuo/AILIS/issues/new?template=bug_report.yml) · [Proposer une fonctionnalité](https://github.com/haowenGuo/AILIS/issues/new?template=feature_request.yml)

## Licence

Le code source est sous [licence MIT](LICENSE). Consultez les [mentions relatives aux composants tiers](installer/R12-THIRD-PARTY-NOTICES.txt) pour les ressources du personnage et Live2D Cubism.
