-- schema.sql : tables de WishList (créées au démarrage si elles n'existent pas)

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  is_admin      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token      text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Une liste par personne (slug = nom dans l'URL : #rudy)
CREATE TABLE IF NOT EXISTS lists (
  id         serial PRIMARY KEY,
  slug       text NOT NULL UNIQUE,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Images déposées depuis le site (JPEG compressé dans le navigateur)
CREATE TABLE IF NOT EXISTS images (
  id         serial PRIMARY KEY,
  mime       text NOT NULL DEFAULT 'image/jpeg',
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gifts (
  id               serial PRIMARY KEY,
  list_id          integer NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  nom              text NOT NULL,
  titre2           text NOT NULL DEFAULT '',
  titre3           text NOT NULL DEFAULT '',
  lien             text NOT NULL DEFAULT '',
  image_id         integer REFERENCES images(id) ON DELETE SET NULL,
  image_url        text NOT NULL DEFAULT '',          -- image externe (https://…)
  cadrage          text NOT NULL DEFAULT '',          -- "x y zoom"
  position         integer NOT NULL DEFAULT 0,
  reserved         boolean NOT NULL DEFAULT false,
  reservation_hash text,                              -- SHA-256 du code secret de la personne qui a réservé
  reserved_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gifts_list_idx ON gifts (list_id, position, id);

-- Réglages du site (thème…)
CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO settings (key, value) VALUES ('theme', 'normal') ON CONFLICT (key) DO NOTHING;
