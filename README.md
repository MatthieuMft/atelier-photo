# L'atelier

Petit logiciel Windows pour un photographe amateur :

- importer une carte SD (rangée par date, avec un nom au choix) et trier les photos ;
- sauvegarder sur un disque externe, tout seul dès qu'il est branché, avec les réglages Lightroom et Photoshop ;
- retrouver une photo (recherche, calendrier) et l'ouvrir dans Photoshop ;
- repérer les doublons et voir ce qui prend de la place.

Le logiciel ne supprime jamais de photo : il copie, ou met de côté dans un dossier « À jeter ».

## Installer

Télécharger `Installer-Atelier.exe` dans la page [Releases](https://github.com/MatthieuMft/atelier-photo/releases/latest).
L'application se met ensuite à jour toute seule.

## Développer

    npm install
    npm test
    node demo/preparer.js
    node server.js --demo
