# Revue de sécurité — S-01 (agent securite, commit be03453), sortie enregistrée par la session principale

Bilan : 0 haute, 1 moyenne, 3 basses (validations vérifiées par script hors dépôt).

### SEC-1 · moyenne · lib/extensions.js:65, 103
Une extension (importée ou d'un autre plugin) peut nommer l'agent `plugin-privé:expert` et se déclarer `confidential: false` ; une importée masque une extension de plugin de même id (293, existant). Scénario : capacité knowledge vers un expert privé, non confidentielle → sa sortie écrite dans le dépôt (D-10/D-16) puis poussée. Correction : refuser `x:nom` si x n'est pas le plugin déclarant, ou forcer confidential dès que l'agent appartient à un plugin (confidentialité calculée d'après le propriétaire de l'agent) ; test.

### SEC-2 · basse · lib/extensions.js:59 (plainText)
Caractères invisibles gardés (tags U+E0000–E007F, zéro-largeur U+200B–200D, U+2060–2064, sélecteurs de variante) : consignes cachées dans description / keywords. Correction : \p{Cf}\p{Co}\p{Cn} et sélecteurs → espace ; tests.

### SEC-3 · basse · lib/extensions.js:63, 92
id numérique ou tableau accepté (ID.test convertit) ; doublons non détectés ; requires.env [["FOO"]] imbriqué. Correction : typeof === 'string' (même défaut existant sur o.id et x.env des secrets : hors périmètre, signalé).

### SEC-4 · basse · lib/glob.js:28
Message d'erreur reprend le motif brut (BIDI U+202E conservé, paire de substitution coupée) → engineeringError exposé par GET /api/extensions. Correction : plainText(e.message, 300).

### À vérifier
Masquage par id (293) à trancher en S-02 ; export .csmx sans bloc non verrouillé par un test ; affichage futur de engineeringError en textContent ; casse des globs (déclencheurs seulement).
