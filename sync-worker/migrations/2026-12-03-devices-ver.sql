-- 3.94 : version de CSM de chaque machine (en-tête x-csm-version), affichée dans le backoffice et la page Mon compte.
ALTER TABLE csm_devices ADD COLUMN ver TEXT NOT NULL DEFAULT '';
