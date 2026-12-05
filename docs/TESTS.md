# Vérification de STEGA 1.0.0

## Résultats observés sur ce Mac

| Contrôle | Résultat |
|---|---|
| Compilation statique avec Node 24 et vérification TypeScript 5.9.3 en mode strict | Exécutées |
| Suite Node | 16 tests réussis |
| Crypto et LSB | UTF-8, messages de 1 octet à 256 Kio, dérivation relue avec l’API crypto Node, sels et nonces distincts, rejet du mauvais mot de passe et des modifications, limites et capacité, transparence et restauration des pixels |
| PNG | Relecture effective d’un PNG compressé par un codec de test indépendant, fichier tronqué, CRC invalide, PNG animé, dimensions et taille excessives |
| Mode hors ligne et mises à jour | Logique du service worker exécutée avec Cache Storage et réseau simulés. Réponse depuis le cache sous un sous-chemin, contrôle strict des ressources, ancien cache conservé après échec d’intégrité |
| Distribution | Réponses HTTP locales à la racine et sous /stega/, contrôle des 29 ressources et de leur intégrité, manifeste et icônes. Aucun déploiement GitHub Pages effectué |
| Interface et codecs | Parcours automatisés PNG, JPEG et WebP dans un DOM simulé avec un Canvas indépendant, puis déchiffrement du PNG produit. Copie, partage et préférences ont été vérifiés avec des doubles. |
| Confidentialité | Revue des sorties réseau et du stockage dans les sources. CSP de production et liste des ressources du service worker vérifiées. Une capture réseau sur appareil réel reste à faire |

Les navigateurs automatisés Chromium, Firefox et WebKit ont été lancés dans des profils dédiés, mais macOS a bloqué leur démarrage dans l’environnement d’exécution avant les tests. La suite Playwright est fournie pour exécuter ces contrôles dans un environnement compatible. Les vérifications du Canvas indépendant et du service worker simulé ne couvrent pas les codecs natifs ni l’installation PWA dans un vrai navigateur.

## Rejouer le parcours avec un DOM simulé

Avec la distribution officielle de Node.js 24 et npm, depuis le dossier du projet, utilisez les commandes suivantes. Le module Canvas indépendant utilise une extension native. Sur ce Mac, le chargement et l’export d’une image synthétique de 4 032 × 3 024 ont pris environ 0,5 seconde dans cet environnement simulé. Le pic de mémoire était de 347 Mio pour tout le processus de test. Ces chiffres ne mesurent pas un navigateur mobile.

```sh
node scripts/build.mjs
npm install --no-save --package-lock=false happy-dom@20.8.3 @napi-rs/canvas@0.1.96
node tests/dom-smoke.mjs
```

## Exécuter les essais navigateur

Avec Node.js 24, npm et un terminal dans la racine du projet, utilisez les commandes suivantes. Les outils sont facultatifs et ne sont pas installés lors du déploiement.

```sh
node scripts/build.mjs
npm install --no-save --package-lock=false playwright@1.57.0
npx playwright install chromium firefox webkit
node --test tests/browser.test.mjs
```

La suite utilise des images synthétiques et un serveur de test en boucle locale, sur un sous-chemin de type GitHub Pages. Elle vérifie le téléchargement réel et la réimportation du PNG, le transfert entre moteurs, l’interface mobile, les langues et thèmes, les requêtes de l’application, une panne de serveur après mise en cache et les mises à jour. Elle vérifie l’éligibilité technique à l’installation par Chromium. L’installation native, les gestes de partage et l’expérience visuelle sur chaque plateforme restent des essais sur appareil.

## Recette sur appareils réels avant diffusion

- Dans Safari sur iPhone ou iPad, installez l’application avec **Sur l’écran d’accueil**, lancez-la une fois en ligne et confirmez un redémarrage hors ligne en mode avion. Répétez sur Chrome pour Android.
- Avec deux appareils, chiffrez un texte de test avec accents et emojis, envoyez le PNG dans WhatsApp comme **Document**, téléchargez-le puis déchiffrez-le sur l’autre appareil. Recommencez avec Mail et AirDrop si ces options sont disponibles. Vérifiez que le texte correspond exactement. Une seconde expédition comme photo permet de vérifier le message d’erreur en cas de réencodage.
- Sur un appareil plus ancien, essayez plusieurs images proches de 12 mégapixels et de petites images transparentes. Mesurez le pic de mémoire et le temps de génération avec l’inspecteur du navigateur. Vérifiez les reprises, la rotation, les feuilles de partage et le téléchargement dans Fichiers.
- Sur Windows et Mac, ouvrez le site HTTPS dans les navigateurs cibles. Vérifiez la navigation au clavier, le zoom, les lecteurs d’écran, le téléchargement, la copie et la mise à jour. Contrôlez dans l’onglet Réseau qu’une opération locale ne transmet ni image ni saisie.
- Après la première publication, vérifiez le lien Pages, la redirection HTTPS, la portée du service worker, le lancement depuis l’icône et les mises à jour avec deux onglets ouverts.
