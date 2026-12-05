# Architecture et format STEGA v1

## Traitement

- Le navigateur sélectionne le fichier local et le valide par signature, dimensions et structure. Pour PNG, il contrôle également les CRC de tous les blocs. JPEG et WebP sont contrôlés structurellement, puis décodés par les codecs du navigateur.
- L’image est lue dans un Canvas 2D sRGB. Le calcul de capacité et l’insertion utilisent les seuls pixels d’alpha 255. Chaque composante de couleur modifiée varie d’au plus une unité dans les pixels décodés.
- Web Crypto dérive une clé non exportable avec PBKDF2-HMAC-SHA-256, 600 000 itérations, un sel aléatoire de 128 bits et le mot de passe encodé en UTF-8. La même phrase de passe produit une nouvelle clé pour chaque nouveau sel. Chaque appel de chiffrement tire aussi un nonce de 96 bits avec `crypto.getRandomValues` et utilise la clé dérivée pour un seul chiffrement.
- AES-256-GCM chiffre le texte UTF-8 et authentifie simultanément l’en-tête et le texte chiffré. Le tag de 128 bits est ajouté au chiffré par Web Crypto. Le lecteur vérifie le format et les bornes avant toute dérivation, puis laisse Web Crypto authentifier le paquet avant de décoder le texte.
- Le Canvas exporte un nouveau PNG à 8 bits par composante. Un aperçu distinct et réduit limite le poids de l’affichage. Le téléchargement utilise une URL `blob:`, et le partage explicite remet un objet `File` au système.
- TypeScript, les modules ES et les API natives composent l’application. Le build Node 24 émet des modules JavaScript et produit un service worker pour les ressources statiques. Les chemins relatifs permettent un déploiement sous le sous-chemin d’un dépôt Pages.

## Enveloppe binaire

Tous les offsets et longueurs sont en octets. Les entiers à plusieurs octets sont en ordre réseau, octet de poids fort en premier.

| Offset | Taille | Champ |
|---:|---:|---|
| 0 | 5 | Marqueur ASCII `STEGA`, hexadécimal `53 54 45 47 41` |
| 5 | 1 | Version dans le quartet haut et suite cryptographique dans le quartet bas. La valeur v1 est `0x11` |
| 6 | 4 | Longueur du chiffré avec son tag, de 17 à 262 160 |
| 10 | 16 | Sel PBKDF2 |
| 26 | 12 | Nonce AES-GCM |
| 38 | variable | Chiffré puis tag GCM de 16 octets |

Les 38 premiers octets servent de données associées AES-GCM. Le mot de passe est pris tel qu’il est saisi et ne subit aucune normalisation Unicode. Le texte applicatif est limité à 262 144 octets UTF-8. À la création, la phrase de passe doit compter au moins 12 points de code et au maximum 256 unités UTF-16. Le lecteur impose une phrase de passe non vide dans la même borne maximale.

Les pixels sont parcourus par lignes, de gauche à droite puis de haut en bas. Pour chaque pixel d’alpha 255, utiliser le bit de poids faible des composantes R, G et B dans cet ordre. Les bits de chaque octet sont lus du poids fort vers le poids faible. L’alpha et les pixels non opaques sont ignorés. La capacité en octets du texte vaut `max(0, min(262144, floor(3 × pixels_opaques / 8) − 54))`. Le lecteur s’arrête à la longueur annoncée, sous réserve des bornes physiques et du format.

Une version future doit conserver le lecteur v1 pour ouvrir les anciens PNG. Les identifiants de version ou de suite inconnus sont rejetés avant le calcul cryptographique.

## Bornes et consommation mémoire

Les fichiers sont limités à 52 Mio, les images à 4 096 pixels par côté et 12,6 mégapixels. Une image RGBA de cette taille représente près de 48 Mio par tampon. Le navigateur peut utiliser plusieurs tampons, notamment pour le décodage et la compression. La taille maximale est une borne de travail, pas une garantie de fonctionnement sur chaque appareil. Le texte est plafonné indépendamment de la taille de l’image. Les tâches actives sont sérialisées et les prévisualisations plafonnées à 880 px sur leur plus grand côté. Les surfaces temporaires sont libérées et les URL d’objets révoquées quand elles ne sont plus utilisées.

## Distribution et mises à jour

Le workflow est déclenché manuellement depuis la branche `main`. Les actions directes sont épinglées par SHA. Le build utilise Node 24, sans installation de paquets, et le travail de publication dispose des seules permissions Pages et OIDC. Le service worker précharge un ensemble fermé de ressources avec leur intégrité SHA-384. Il conserve l’ancienne version si la nouvelle est incomplète. Il ne met en cache que les fichiers compilés et supprime les anciens caches de son propre chemin lors de l’activation. Les contrôles d’intégrité protègent contre un mélange de fichiers et une livraison partielle. La livraison du service worker lui-même dépend de HTTPS et de la confiance accordée à GitHub et au dépôt.

## Limites et revue de sécurité

- **Détection.** Le marqueur, la longueur et l’ordre de parcours sont publics. Un adversaire peut reconnaître le format, connaître la longueur du texte et analyser les pixels. La distribution des modifications près du début de l’image laisse une signature statistique. Choisissez une image originale et gardez le fichier PNG intact.
- **Attaque hors ligne.** Le sel et PBKDF2 augmentent le coût des essais, et le tag permet de vérifier une hypothèse de mot de passe. La confidentialité dépend fortement de l’entropie de la phrase choisie. La version v1 utilise PBKDF2 pour la compatibilité native et n’intègre pas de fonction à mémoire dure. STEGA n’assure ni l’identité de l’expéditeur, ni la protection des messages passés si leur mot de passe est découvert.
- **Intégrité.** AES-GCM authentifie l’enveloppe et le message. La photo entière n’est pas authentifiée. Un en-tête endommagé ou retiré peut être présenté comme une absence de message. La compression avec perte, les captures, les conversions de couleurs et certains réglages antifingerprinting peuvent casser le transport LSB.
- **Entrées.** Les signatures et les longueurs sont vérifiées avant l’allocation du paquet ou le décodage de l’image complète. Les codecs restent ceux du navigateur, et une image malformée peut encore exploiter une faiblesse du navigateur ou consommer des ressources. Les métadonnées et profils colorimétriques du fichier sont traités par le décodeur. L’export Canvas réencode les pixels et n’a pas pour fonction de préserver les métadonnées.
- **Contexte local.** Un navigateur, une extension ou un système compromis peut lire le contenu. Les buffers de texte temporaires sont effacés quand c’est possible, mais JavaScript, les services système, le presse-papiers et la mémoire du navigateur ne permettent pas de garantir un effacement physique. La page ne journalise pas les saisies. La politique CSP bloque notamment les connexions initiées par l’application, les scripts tiers et les soumissions de formulaires.
- **Origine et déploiement.** Les dépôts Pages partageant le même nom d’hôte partagent aussi une origine web. Utilisez un compte ou une organisation de publication de confiance et protégez le compte GitHub, les accès au dépôt et sa branche principale. Sur Pages, la politique CSP incluse dans la page n’impose pas de règle HTTP `frame-ancestors`. Les dépendances de déploiement et la chaîne de livraison restent à surveiller.
- **Validation.** La revue du code a porté sur la crypto, les parsers, les limites de ressources, les flux de données et les mises à jour. Un audit indépendant et une mesure réelle sur appareils mobiles restent à faire pour évaluer les usages sensibles.

[Web Cryptography API, W3C](https://www.w3.org/TR/WebCryptoAPI/) · [Mode GCM, NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final) · [Paramètres PBKDF2-HMAC-SHA-256, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
