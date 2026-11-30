# Listes de Noël

Site statique hébergé sur GitLab Pages. Chaque fichier du dossier listes donne une liste, et donc un onglet dans la barre de navigation (rudy.yml donne l'onglet Rudy). Les images vont dans le dossier images, ou peuvent être des URL complètes.

Format d'une liste :

```yaml
- nom: Casque Sony WH-1000XM5
  lien: https://www.amazon.fr/...
  image: images/rudy/casque.jpg
  reserve: false
  reserve_par: ""
```

Les cadeaux sont repérés par leur position dans le fichier. Évite de réordonner ou de supprimer des cadeaux une fois que la liste est partagée : ajoute les nouveaux à la fin.

## Mise en place

1. Crée le projet sur gitlab.com et pousse ces fichiers sur main.
2. Settings > CI/CD > Pipeline trigger tokens : crée un token.
3. Settings > Access tokens : crée un Project Access Token, rôle Maintainer, scopes api et write_repository.
4. Settings > CI/CD > Variables : ajoute PROJECT_TOKEN (masquée) avec la valeur de ce token.
5. Toujours dans les variables CI/CD, vérifie que les variables de pipeline sont autorisées (rôle minimum Maintainer ou Developer). Sinon, les variables envoyées par le site sont refusées.
6. Dans site/app.js, renseigne PROJECT_ID (Settings > General) et TRIGGER_TOKEN.
7. Pousse. Le site est publié sur l'URL indiquée dans Deploy > Pages.

## Fonctionnement

Quand quelqu'un clique sur « Je réserve », le site lance un pipeline avec la liste, la position du cadeau et le prénom. Le job reserve met à jour le YAML et pousse le commit, ce qui relance le job pages. Il faut compter une à deux minutes avant que tout le monde voie la réservation. En attendant, la personne qui a réservé voit « Réservation en cours ».

Pour ne pas voir qui a réservé quoi sur le site, passe AFFICHER_QUI_A_RESERVE à false dans app.js. Le nom reste quand même dans le YAML et dans l'historique Git.
