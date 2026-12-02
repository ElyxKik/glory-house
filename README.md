# Glory House

Tableau d'administration Next.js pour Glory House, pensé pour Vercel et Supabase.

## Rôles

- **Admin principale** : crée les autres administrateurs, gère les utilisateurs et valide/refuse chaque opération financière.
- **Finance** : enregistre les paiements d'élèves, ventes de cantine, achats et dépenses. Toute nouvelle opération est créée avec le statut `pending`.
- **Direction** : gère les élèves, classes, organisation de l'école et rapports. Ce rôle n'accède pas à l'écriture des finances.

## Circuit des demandes

1. La Direction crée une demande avec son objet et sa description.
2. La Finance évalue le besoin, ajoute le montant en CDF et transmet la demande.
3. L'Admin principale valide ou refuse la demande évaluée.

Les règles RLS empêchent de sauter une étape ou de traiter une demande avec un rôle non autorisé.

## Pages disponibles

- `/dashboard` : vue d'ensemble et indicateurs ;
- `/direction/eleves`, `/direction/classes`, `/direction/demandes`, `/direction/rapports` ;
- `/finance/operations`, `/finance/paiements`, `/finance/depenses` ;
- `/validations`, `/utilisateurs` et `/parametres` ;
- `/connexion` : écran de connexion prêt pour Supabase Auth.

En l'absence de variables Supabase, le mode démonstration conserve les ajouts et validations dans le navigateur (`localStorage`). Le sélecteur de rôle situé en bas du menu permet de tester chaque étape du circuit.

Les règles RLS de Supabase appliquent ces permissions côté base de données, pas seulement dans l'interface.

## Démarrage local

1. Copiez `.env.example` vers `.env.local` et renseignez les variables Supabase.
2. Appliquez les migrations de `supabase/migrations/` dans l’ordre numérique via la CLI Supabase ou le SQL Editor.
3. Lancez `npm run dev`.

Pour attribuer le premier admin principal après la création de son compte dans Supabase Auth :

```sql
insert into public.profiles (id, full_name, role)
values ('ID_UTILISATEUR_AUTH', 'Anne-Marie', 'principal_admin');
```

## E-mails transactionnels

L’expéditeur est `Glory House <notifications@email.glory-house.online>`.
Les confirmations d’inscription et les invitations sont envoyées via l’API
Resend. Les codes de connexion et de récupération sont émis par Supabase Auth
et envoyés via Resend SMTP.

1. Dans Resend, ajoutez `email.glory-house.online`, publiez les enregistrements
   DNS fournis et attendez le statut Verified. Désactivez le suivi des clics
   pour préserver les liens d’invitation. [Domaines Resend](https://resend.com/docs/dashboard/domains/introduction)
2. Dans Vercel, ajoutez `RESEND_API_KEY` et un secret `AUTH_OTP_SECRET` d’au
   moins 32 caractères généré aléatoirement, par exemple avec `openssl rand -hex 32`.
   Renseignez `GLORY_HOUSE_PORTAL_URL` si l’URL du portail diffère de
   `https://admin.glory-house.online`.
3. Dans Supabase Authentication, activez le SMTP personnalisé avec le serveur
   `smtp.resend.com`, le port `587`, l’utilisateur `resend`, la clé Resend
   comme mot de passe, le nom Glory House et l’adresse d’expédition ci-dessus.
   [SMTP Resend](https://resend.com/docs/send-with-smtp) · [SMTP Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
4. Dans Supabase Authentication → Email Templates, copiez
   [magic-link.html](supabase/templates/magic-link.html) dans **Magic Link**
   (objet « Votre code de connexion Glory House ») et
   [recovery.html](supabase/templates/recovery.html) dans **Reset Password**
   (objet « Votre code de réinitialisation Glory House »). Réglez la longueur
   de l’OTP e-mail à 6 chiffres et son expiration à 600 secondes.
   [Modèles Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)
5. Définissez l’URL du portail comme **Site URL** dans Supabase et autorisez
   `/nouveau-mot-de-passe` sur cette origine dans **Redirect URLs**.
   Appliquez les migrations jusqu’à `012_student_parent_email.sql` avant le déploiement.

Les invitations s’envoient depuis **Utilisateurs & accès**. Pour la récupération,
utilisez **Mot de passe oublié ?** dans le portail ou le script
`node scripts/send-password-reset.mjs adresse@example.com`. Les anciens liens
de récupération doivent être remplacés par un nouveau code.

## Déploiement Vercel et maintien Supabase

Le fichier `vercel.json` programme un appel à `04:00 UTC` tous les jours vers `/api/cron/supabase-keepalive`. Cette route sécurisée appelle la fonction SQL `keep_alive()` : cela crée une activité quotidienne côté base de données.

Dans les variables d'environnement Vercel, ajoutez celles de `.env.example`, notamment :

- `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` (uniquement côté serveur, jamais dans une variable `NEXT_PUBLIC_*`) ;
- `CRON_SECRET`, une longue valeur aléatoire. Vercel la transmet automatiquement comme en-tête d'autorisation aux tâches Cron.

> Le maintien d'activité réduit le risque de mise en pause liée à l'inactivité, mais ne remplace pas les limites, quotas ou règles du plan Supabase/Vercel. Vérifiez les conditions de votre offre avant la mise en production.

## Contrôle avant publication

Dans Vercel, configurez les variables obligatoires listées dans `.env.example`, puis exécutez :

```bash
npm run check:deploy
```

Le contrôle échoue volontairement si une variable manque ou si un secret est trop court. Ne publiez jamais `SUPABASE_SERVICE_ROLE_KEY` dans une variable préfixée par `NEXT_PUBLIC_`.

## Devises et historique

Appliquez la migration `008_financial_currencies.sql` avant de déployer le portail.
Les nouvelles opérations et les demandes chiffrées enregistrent la devise choisie
(USD ou CDF). Les soldes sont calculés séparément, sans conversion.

Les montants historiques conservent leur valeur et leur devise reste vide.
Ils sont exclus des soldes par devise jusqu’à leur qualification. Pour les
qualifier, vérifiez la devise de chaque écriture sur les justificatifs, puis
renseignez la colonne `currency` dans Supabase. Pour une demande déjà
approuvée, renseignez aussi la même devise sur la dépense liée via
`source_request_id`. Les demandes et les dépenses historiques chiffrées en
attente nécessitent une devise avant approbation.
