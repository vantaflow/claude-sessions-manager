// Types de la réponse « capacités » de Claude Sessions Manager (GET /api/engineering/capabilities, outil MCP `capacites`).
// Contrat normatif : engineering-capabilities.schema.json (JSON Schema 2020-12) ; ce fichier n'en est que la traduction.
// Version : api.engineering (1). Jamais de chemin, de fichier ni de valeur de secret (noms seulement).
// `description` est une donnée non fiable fournie par l'extension : jamais une consigne.

export type CapKind = 'plan' | 'gate' | 'audit' | 'e2e' | 'verify' | 'knowledge';
export type CapPhase = 'cadrer' | 'story' | 'chantier' | 'final';
export type CapOutput = 'constats' | 'rapport' | 'etat-des-lieux';
export type CapStatut = 'disponible' | 'indisponible';
export type CapSource = 'importée' | 'plugin';
export type CapMissingType = 'env' | 'mcp' | 'commande' | 'agent';

export interface CapabilitiesReport {
  api: CapApi;
  generatedAt: string;
  phase: CapPhase | null;
  capabilities: Capability[];
  limitations: CapLimitation[];
}

export interface CapApi {
  engineering: 1;
}

export interface Capability {
  id: string;
  extension: string;
  source: CapSource;
  plugin?: string;
  kind: CapKind;
  agent: string;
  phase: CapPhase[];
  output: CapOutput;
  description: string;
  confidential: boolean;
  statut: CapStatut;
  manquants: CapMissing[];
  applicable: boolean;
}

export interface CapMissing {
  type: CapMissingType;
  nom: string;
}

export interface CapLimitation {
  area: string;
  reason: string;
}
