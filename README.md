# L'atelier

Petit logiciel Windows pour un photographe amateur : choisir des photos (carte SD ou dossier),
les trier, les sauvegarder sur un disque externe et voir ce qui prend de la place.

Le logiciel ne supprime jamais de photo : il copie, ou met de côté dans un dossier « À jeter ».

## Installer

Télécharger `Installer-Atelier.exe` dans la page [Releases](https://github.com/MatthieuMft/atelier-photo/releases/latest).
L'application se met ensuite à jour toute seule.

## Développer

    npm install
    npm test
    node demo/preparer.js
    node server.js --demo
