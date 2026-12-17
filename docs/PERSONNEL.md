# Gestion du personnel Blanco

Administration : `/admin/personnel`, avec le compte administrateur existant.
Portail salarié : `/equipe#invitation=...`, avec lien personnel + PIN de six chiffres.
Confidentialité : `/equipe/confidentialite`.

## Utilisation

1. Compléter les fiches Joudy et Ophélie ou ajouter un employé. Aucun contrat ni horaire n’est inventé : 0 heure contractuelle signifie « non renseigné ».
2. Dans Accès salarié, créer le lien et choisir le PIN. Copier le lien et transmettre le PIN séparément. Remplacer ou révoquer l’accès coupe les anciennes sessions. Archiver un salarié conserve son dossier mais révoque ses accès.
3. Choisir le mois, toucher une journée et choisir heures/minutes dans les sélecteurs. Les brouillons sont sauvegardés après une courte pause. Les changements de journée attendent la sauvegarde ; une erreur reste visible et permet de recharger explicitement.
4. Le salarié envoie une proposition. La direction peut approuver, renvoyer avec commentaire ou retirer la proposition. La direction peut aussi saisir directement et valider, ou conserver un brouillon.
5. Une correction ne remplace jamais les heures approuvées avant validation. La correction directe d’heures validées conserve un motif d’audit, généré automatiquement si le responsable ne renseigne pas de commentaire. Les versions concurrentes sont refusées.
6. Traiter toutes les propositions avant le relevé définitif. Générer un PDF par salarié ou tous les PDF actifs dans un ZIP. Excel complémentaire disponible. Télécharger les documents puis les transmettre manuellement au comptable ; aucun e-mail n’est envoyé automatiquement.

## Calcul

Les entrées comportent une arrivée, une pause facultative et un départ, avec un indicateur explicite de lendemain. Une seule plage avec une pause par date de début. Le formulaire de période peut proposer ou valider une absence sur 1 à 62 jours, pour les journées réelles ; préparer les absences futures dans le planning prévisionnel. Un conflit annule toute la période au lieu d’écraser une journée. Les heures chevauchant une autre plage approuvée sont refusées.

Le calcul utilise Europe/Paris et le temps réellement écoulé. Les heures inexistantes au changement d’heure sont refusées ; une heure ambiguë d’automne utilise l’occurrence en heure standard. Les heures et les pauses passant minuit sont ventilées dans les dates, semaines ISO et mois réels. Les jours travaillés sont les dates civiles ayant des minutes approuvées. Les mois voisins sont lus pour compléter les semaines et reports de minuit.

Les onze jours fériés métropolitains sont générés, sans jours spécifiques Alsace-Moselle. Le 1er mai est identifié. Un jour férié n’impose aucun statut ni majoration. Les absences ne sont pas du travail effectif. Le chiffre contractuel annuel/12 est une référence moyenne indicative ; aucun écart n’est assimilé automatiquement à des heures supplémentaires. Les règles de paie et la convention collective restent à vérifier par la direction et le comptable.

## Archives, documents et sauvegarde

Les rapports stockent un instantané versionné indépendant des modifications ultérieures. Le PDF est également archivé dans le bucket privé `personnel-documents`, limité à 5 Mo et PDF/JPEG/PNG. Les justificatifs ne sont exposés qu’aux administrateurs. Une génération interrompue conserve son instantané et peut être reprise depuis les archives.

Le bouton Exporter la sauvegarde fournit les fiches, jours, rapports, documents référencés et audit en JSON, sans PIN, liens secrets ou sessions. Télécharger aussi les pièces jointes et PDF si nécessaire. Ce bouton ne configure pas une sauvegarde automatique du fournisseur ; définir une fréquence d’export et une durée de conservation adaptée avec la direction. Les liens et PIN doivent être recréés après restauration.

## Sécurité et déploiement

Migrations : `supabase/migrations/20261122202414_personnel.sql`, puis `supabase/migrations/20261122204701_personnel_absence_ranges.sql`.
Tables `blanco_private.hr_*` : RLS activée, aucun accès direct anon/authenticated.
`public.personnel_api` est un wrapper invoker ; la fonction privée vérifie `public.menu_admins` pour l’administration, ou une session de salarié liée à sa seule fiche. Les PIN sont bcrypt, les liens/sessions aléatoires 256 bits sont hachés et le login est limité par lien et IP. La session salarié reste dans sessionStorage et expire après 30 jours ; aucune donnée personnelle n’est mise dans le cache public du site ou de la TV.

Le propriétaire définit les personnes autorisées et les durées de conservation. La note de confidentialité décrit le fonctionnement ; elle ne remplace pas l’organisation RGPD du responsable de traitement. L’archivage n’efface pas les documents comptables.

## Vérification

`npm test`, `npm run build`, `npx playwright test`.
Tests spécifiques : droits et isolation PostgreSQL/PGlite, approbation et corrections, sessions révoquées, archivage immutable, minute précise, minuit/semaines/mois, DST, années bissextiles et jours fériés. Le test navigateur utilise le vrai RPC sur PGlite pour le parcours salarié → direction → PDF/Excel et une vue mobile.

## Programme hebdomadaire et WhatsApp

Dans chaque fiche, l’onglet Planning est réservé à la direction. Choisir la vue Semaine ou Mois, sélectionner la période et remplir les journées. Les modifications valides sont sauvegardées automatiquement ; sélectionner PDF ou Excel pour exporter. Les dates sont générées et les chevauchements refusés, y compris avec les semaines voisines. Les modifications concurrentes exigent un rechargement. Le planning est prévisionnel : il n’ajoute aucune ligne aux heures réellement déclarées ni aux relevés comptables. Son total correspond aux postes dont la prise de poste commence dans la période affichée.

Le bouton Partager sur WhatsApp utilise le partage natif de fichiers quand disponible : le responsable choisit WhatsApp. Sinon le fichier est téléchargé et une conversation wa.me s’ouvre avec le programme prérempli ; joindre manuellement le fichier. Le numéro principal de la fiche est utilisé (préfixe France pour un numéro national), sinon choisir le contact dans WhatsApp. Le responsable confirme toujours l’envoi. Aucun PIN, lien d’invitation, contact d’urgence ou donnée de contrat n’est partagé. Aucun envoi automatique, API WhatsApp payante ou service tiers n’est ajouté.

Les plannings sont stockés dans hr_weekly_plans avec RLS et contrôle propriétaire, et inclus dans l’export JSON du site. Migration : 20261123145935_personnel_weekly_planning.sql.

## Périodes libres, planification mensuelle et fiabilité (06/12/2026)

Toute l’interface s’ouvre en français, sans reprendre une ancienne préférence arabe. Les sélecteurs de dates affichent explicitement jour / mois / année. Les dates des écrans, PDF, Excel et messages de partage utilisent JJ/MM/AAAA ; les identifiants techniques et noms de fichiers restent en ISO.

Dans **Rapports**, choisir **Du / Au**, un ou plusieurs employés (actifs ou archivés), puis PDF ou Excel. La période peut traverser des mois ou des années, jusqu’à dix ans. Un seul employé donne un document ; plusieurs employés donnent un ZIP contenant un fichier indépendant par employé, avec identifiant pour éviter les collisions de noms. Les jours non déclarés, absences, pauses, reports de minuit et totaux réels sont détaillés. Les demandes non traitées de la période bloquent le relevé définitif. Les horaires planifiés ne sont jamais lus par le générateur comptable. Le téléchargement et le partage restent des actions du responsable ; aucun envoi automatique au cabinet Olivier.

Chaque génération conserve un instantané versionné. Une reprise après erreur utilise le même identifiant de demande, sans créer de doublon. Les archives du salarié donnent accès au PDF et à Excel pour toutes les périodes, y compris les anciens relevés mensuels.

Dans **Planning**, la vue mensuelle permet de préparer les jours à l’avance. **Copier une semaine enregistrée** remplace les horaires prévus après confirmation si la période contient déjà un planning ; en vue mensuelle, le modèle est répété. Une sauvegarde mensuelle est atomique : tout conflit de version ou chevauchement annule l’ensemble de l’opération. Les jours hors du mois dans les semaines limitrophes sont préservés. Les exports et WhatsApp utilisent la période affichée. Les fichiers ne sont préparés qu’à la demande, pour éviter le chargement de polices et la génération PDF pendant la saisie.

Dans **Heures travaillées**, le responsable voit les horaires prévus, peut les reprendre, les vérifier ou les corriger, puis **Valider ces horaires**. Cette dernière action reste obligatoire et les heures futures ne peuvent pas être validées comme travail réel.

Les brouillons de journée se sauvegardent après 650 ms de pause ; le planning valide après 800 ms. La saisie reste possible pendant la sauvegarde d’un brouillon. La navigation interne attend la sauvegarde de la dernière modification. Les séquences sont sérialisées, les versions comparées en base, et les requêtes expirent après 20 secondes avec un message français. Les calculs et les composants de journées sont mémorisés pour éviter de recalculer tout le mois à chaque frappe.

En cas de coupure, les brouillons sont conservés dans sessionStorage, séparés par administrateur/session et employé ; ils survivent au rechargement dans le même onglet, pas à la fermeture complète du navigateur. Un brouillon dont la version correspond au serveur est repris automatiquement. Un brouillon plus ancien reste disponible via **Reprendre le brouillon local pour vérification**, sans écraser automatiquement les données récentes. Les formulaires d’absence conservent aussi leur saisie locale avant envoi. La déconnexion explicite efface ces brouillons locaux. Une fiche personnelle modifiée exige un enregistrement avant de changer de page.

Migration additive : `20261206102845_personnel_periods_reliability.sql`. Les wrappers publics `personnel_reporting` et `personnel_planning_period` sont invoker, réservés à authenticated ; leurs fonctions privées vérifient toujours `menu_admins`. Aucun accès direct aux tables privées n’est ajouté. Les anciens clients et instantanés restent compatibles.

## Correctif de saisie et de planification — 08/12/2026

Un horaire partiellement rempli pouvait faire échouer le calcul du lien WhatsApp pendant le rendu du planning. Le brouillon conservé provoquait à nouveau l’erreur au retour sur cette période. Ce calcul est désormais protégé : la saisie et la navigation restent disponibles, le partage attend des horaires complets. Les brouillons du navigateur sont également validés avant restauration, sans supprimer les données enregistrées.

Les fins de mois n’utilisent plus `Array.prototype.at`, absent de certains navigateurs. Les dates internes et conversions Europe/Paris sont assemblées à partir de `formatToParts`, sans interpréter une date localisée comme une date ISO. Les calculs de minuit et des changements d’heure conservent leurs tests.

Le bouton **Planning à l’avance** et le lien direct `/admin/personnel?view=planning` ouvrent la préparation indépendamment des propositions d’heures réelles et des archives comptables. Toucher une date future dans le calendrier ouvre aussi le planning. Le changement de salarié conserve la vue planning. Une saisie inachevée est conservée dans son brouillon local avant de changer de période ; elle n’est jamais validée ni comptabilisée par cette navigation. Si le stockage local est indisponible, la sauvegarde reste nécessaire avant de quitter afin de préserver la saisie.

Le calendrier d’heures réelles n’attend plus la lecture des horaires prévus pour s’afficher. Les réponses tardives restent limitées au salarié, à la période et à la session qui les ont demandées. Une protection d’affichage en français permet de réessayer si une autre erreur survient, au lieu d’un écran blanc.

Aucune migration, suppression, conversion automatique de brouillons ou modification des relevés existants n’est nécessaire pour ce correctif. Les règles de validation des heures réelles et de génération des relevés définitifs restent distinctes de la planification.

## Retirer un salarié et enregistrer sans remarque

Dans **Informations**, le bouton **Supprimer de l’équipe** retire le salarié de la liste active après confirmation. Il utilise l’archivage existant, conserve les heures et les relevés, et révoque le lien et les sessions du salarié. Le dossier reste accessible avec **Anciens employés** ; cocher **Employé actif** puis enregistrer permet de le réactiver. Un nouveau lien d’accès doit être créé si nécessaire. Après le retrait, l’application sélectionne le prochain salarié actif, ou affiche une équipe vide si le dernier salarié vient de partir.

Dans **Heures travaillées**, **Enregistrer les heures** valide les horaires réels sans demander de remarque. Lorsqu’une journée déjà validée est corrigée, un motif d’audit français est ajouté automatiquement si le responsable laisse son commentaire vide. Les remarques et consignes restent facultatives. Les commentaires de renvoi d’une demande conservent leur rôle explicatif.

Pour une date future, **Enregistrer les horaires prévus** enregistre une journée dans le planning, en préservant les autres journées de sa semaine et leurs versions. Il ne crée ni ne valide d’heures réelles. Une saisie future incomplète peut être conservée en brouillon local ; l’enregistrement en ligne du planning exige des horaires complets. La préparation hebdomadaire ou mensuelle reste disponible depuis **Planning à l’avance**.

Le bouton **Enregistrer le planning** reste disponible après une sauvegarde automatique. Un clic sans nouvelle modification confirme l’état déjà enregistré et ne crée pas une nouvelle version. Aucune note n’est nécessaire pour l’activer ou sauvegarder des horaires.
