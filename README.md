# WEB-WishList

Site de listes de Noël hébergé sur GitHub Pages. Chaque fichier du dossier listes donne une liste et un onglet dans la barre de navigation (rudy.yml donne l'onglet Rudy). Les images vont dans le dossier images, ou peuvent être des URL complètes.

Format d'une liste :

```yaml
- nom: Casque Sony WH-1000XM5
  lien: https://www.amazon.fr/...
  image: images/rudy/casque.jpg
  reserve: false
```

Les cadeaux sont repérés par leur position dans le fichier.

## Fonctionnement

- **Réserver** (tout le monde) : le bouton « Je réserve » demande une simple confirmation. La réservation est anonyme : seul « Déjà réservé » s'affiche.
- **Ajouter / supprimer** (admin) : le lien « 🔑 Gérer » en bas de page demande le mot de passe. Une fois connecté, un bouton « Ajouter un cadeau » et une corbeille sur chaque carte apparaissent. Les images ajoutées depuis la page sont des URL.

Le site appelle un Worker Cloudflare qui garde le token GitHub (et vérifie le mot de passe admin), puis lance le workflow `reserve` ou `cadeau`. Ceux-ci modifient le YAML, commitent et redéploient le site. Il faut compter une à deux minutes avant que les autres voient le changement.

Le code du Worker est dans le dossier worker. Il se colle dans le dashboard Cloudflare et n'est pas déployé par GitHub. Variables à définir : `GITHUB_TOKEN` et `ADMIN_PASSWORD` (secrets), `REPO`, `ALLOWED_ORIGIN`.

## Versions

semantic-release publie une version à chaque push sur main selon les messages de commit (`feat:`, `fix:`…) et met à jour `CHANGELOG.md`.
