# WEB-WishList

Site de listes de Noël hébergé sur GitHub Pages. Chaque fichier du dossier listes donne une liste et un onglet dans la barre de navigation (rudy.yml donne l'onglet Rudy). Les images vont dans le dossier images, ou peuvent être des URL complètes.

Format d'une liste :

```yaml
- nom: Casque Sony WH-1000XM5
  lien: https://www.amazon.fr/...
  image: images/rudy/casque.jpg
  reserve: false
  reserve_par: ""
```

Les cadeaux sont repérés par leur position dans le fichier. Une fois la liste partagée, ajoute les nouveaux cadeaux à la fin et évite d'en déplacer ou d'en supprimer.

## Fonctionnement

Le bouton « Je réserve » envoie la liste, la position du cadeau et le prénom au Worker Cloudflare. Le Worker garde le token GitHub et lance le workflow reserve, qui met à jour le YAML, commit et redéploie le site. Il faut compter une à deux minutes avant que les autres voient la réservation.

Le code du Worker est dans le dossier worker. Il se colle dans le dashboard Cloudflare et n'est pas déployé par GitHub.
