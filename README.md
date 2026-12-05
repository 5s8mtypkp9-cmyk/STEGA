# STEGA

STEGA est une application web installable qui chiffre un message et l’insère dans les pixels d’une image. Le destinataire ouvre le fichier PNG dans STEGA et saisit la phrase de passe convenue. Tout le traitement se fait sur l’appareil. L’application fonctionne en français ou en anglais, en thème sombre ou clair.

## Essayer sur ce Mac

1. Ouvrez le dossier STEGA et double-cliquez sur **Lancer STEGA sur Mac.command**.
2. Dans Safari ou Firefox, ouvrez [STEGA en local](http://127.0.0.1:4173/).
3. Laissez la fenêtre Terminal ouverte pendant l’essai. Pour arrêter le serveur lancé par cette fenêtre, appuyez sur **Contrôle + C**.

Le lanceur utilise Node.js 24 s’il est installé ou le Node.js fourni avec l’application ChatGPT sur ce Mac. Lorsque le port est déjà occupé par le serveur STEGA, ouvrez simplement l’adresse ci-dessus. Sur un autre ordinateur avec [Node.js 24](https://nodejs.org/fr/download) et un terminal ouvert dans ce dossier, lancez les deux commandes suivantes.

```sh
node scripts/build.mjs
node scripts/serve.mjs
```

Sous Windows, vous pouvez ouvrir le dossier dans l’Explorateur, saisir `powershell` dans la barre d’adresse et exécuter ces commandes. Le serveur d’essai écoute uniquement sur l’adresse locale du Mac ou du PC. Pour tester l’iPhone, utilisez l’adresse HTTPS du site publié.

## Envoyer et lire un message

1. Dans **Chiffrer un message**, choisissez une image fixe PNG, JPEG ou WebP. Une photo HEIC doit d’abord être convertie en JPEG ou PNG.
2. Écrivez le texte et choisissez une phrase de passe longue que vous transmettrez séparément, par un canal de confiance.
3. Cliquez sur **Générer le PNG**, puis **Télécharger**. Le bouton **Partager** apparaît lorsque le navigateur permet le partage natif de ce fichier.
4. Dans WhatsApp, ouvrez les pièces jointes, choisissez **Document** et joignez le PNG téléchargé. La sélection comme photo, même en haute définition, peut modifier les pixels. Pour Mail ou AirDrop, envoyez le fichier à sa taille originale.
5. Le destinataire télécharge la pièce jointe originale, sélectionne **Déchiffrer une image** et saisit la phrase de passe exacte.

Changer d’écran efface les saisies et le dernier résultat du formulaire. Téléchargez le PNG ou copiez le texte déchiffré avant de quitter l’écran. L’original importé reste intact. Le PNG réencodé peut être plus volumineux qu’un JPEG ou qu’un WebP.

## Publier gratuitement sur GitHub Pages

Le code source et le site sont publics avec cette configuration gratuite. Le compte GitHub est nécessaire uniquement pour la personne qui publie. Gardez vos images et messages personnels hors du dépôt. [Conditions de disponibilité de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages)

1. Dans GitHub, créez un **dépôt public** nommé `stega`, sans README ni autre fichier initial.
2. Dans Terminal, placez-vous dans le dossier du projet. Exécutez les commandes ci-dessous en remplaçant `VOTRE_PSEUDO` par votre identifiant GitHub. Si vous utilisez Git pour la première fois, son premier commit peut demander votre nom et une adresse e-mail. Vous pouvez utiliser l’adresse `noreply` indiquée dans les réglages GitHub. Envoyez uniquement le code du projet.

   ```sh
   git init -b main
   git add .gitignore .github README.md "Lancer STEGA sur Mac.command" package.json tsconfig.json docs public scripts src tests
   git commit -m "Publier STEGA 1.0.0"
   git remote add origin https://github.com/VOTRE_PSEUDO/stega.git
   git push -u origin main
   ```

   Git demande une connexion pour pousser vers GitHub. Vous pouvez aussi ajouter le dossier comme dépôt local dans [GitHub Desktop](https://desktop.github.com/), valider les fichiers sur la branche `main` et publier le dépôt en mode public. Ne sélectionnez aucun fichier personnel.

3. Sur la page du dépôt GitHub, ouvrez **Settings → Pages** et choisissez **GitHub Actions** dans **Source**.
4. Ouvrez **Actions → Deploy STEGA to GitHub Pages → Run workflow**. Sélectionnez `main` et confirmez. Le workflow compile, exécute les tests Node et déploie le résultat seulement si ces tests passent. Un envoi de code sur GitHub ne lance pas le workflow.
5. Ouvrez l’adresse HTTPS affichée par le travail `deploy`, généralement `https://VOTRE_PSEUDO.github.io/stega/`. Cochez **Enforce HTTPS** dans **Settings → Pages** si cette option apparaît.

[Configurer la publication GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [Authentifier Git auprès de GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github)

## Installer sur iPhone ou iPad

1. Ouvrez l’adresse **HTTPS** de STEGA dans **Safari**.
2. Touchez **Partager**, au besoin depuis le menu de la page. Choisissez **Sur l’écran d’accueil**. Si l’action manque, cherchez-la dans **Modifier les actions**.
3. Activez **Ouvrir comme app web** lorsque l’option apparaît. Touchez **Ajouter**.
4. Lancez STEGA depuis l’écran d’accueil pendant que vous êtes connecté. Dans **Paramètres et aide → Installer STEGA**, attendez le statut « Cette version est prête pour une utilisation hors ligne ».
5. Activez le mode avion et essayez de chiffrer puis déchiffrer un PNG de test. Réactivez ensuite le réseau pour recevoir les mises à jour.

[Guide Apple pour ajouter un site à l’écran d’accueil](https://support.apple.com/fr-ch/guide/iphone/iphea86e5236/ios)

Sur Android, ouvrez STEGA dans Chrome et utilisez **⋮ → Installer l’application** ou **Ajouter à l’écran d’accueil**. Sur Mac, Safari peut proposer **Fichier → Ajouter au Dock**. Chrome et Edge proposent leur commande d’installation sur ordinateur lorsque les conditions du navigateur sont remplies. Le site reste utilisable dans un navigateur compatible.

## Mettre à jour

1. Modifiez le code et incrémentez la version dans `package.json`.
2. Exécutez la compilation et les tests. Envoyez le commit sur `main`, puis relancez le workflow manuellement.
3. Une fois connecté, ouvrez STEGA et laissez le nouveau cache se préparer. Depuis **Accueil** ou **Paramètres et aide**, utilisez **Actualiser** lorsque le bandeau de mise à jour apparaît. La mise à jour s’active aussi après fermeture de toutes les fenêtres de l’ancienne version.
4. En cas de régression, rétablissez sur `main` un état connu et relancez le même workflow. Gardez les versions de lecture historiques si le format évolue.

## Développement et vérification

La compilation retire les types via Node.js 24 et ne télécharge rien. Les outils de vérification facultatifs sont documentés avec leurs versions. Le dossier `dist/` contient les fichiers statiques à servir. `public/` contient l’interface, les icônes et le manifeste. `src/` contient le code TypeScript.

```sh
node scripts/build.mjs
node --test tests/core.test.mjs tests/png.test.mjs tests/service-worker.test.mjs
```

- [Architecture, format v1 et revue de sécurité](docs/TECHNIQUE.md)
- [Politique de confidentialité](docs/CONFIDENTIALITE.md)
- [Dépendances et licences](docs/DEPENDANCES.md)
- [Résultats et essais sur appareils](docs/TESTS.md)
