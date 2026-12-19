// Types du rapport d'environnement de Claude Sessions Manager (Environment Intelligence).
// Contrat normatif : environment.schema.json (JSON Schema 2020-12) ; ce fichier n'en est que la traduction.
// Version : api.engineering (1). Jamais de chemin, de valeur d'environnement ni de contenu de fichier.

export type EnvToolStatus = 'ok' | 'absent' | 'timeout' | 'error';
export type EnvRecommendationKind = 'installed' | 'propose' | 'limitation';
export type EnvSectionName = 'runtimes' | 'packages' | 'build' | 'quality' | 'mutation' | 'browsers' | 'databases' | 'containers';

export interface EnvironmentReport {
  api: EnvApi;
  generatedAt: string;
  machine: EnvMachine;
  project?: EnvProject;
  recommendations: EnvRecommendations;
  limitations: EnvLimitation[];
}

export interface EnvApi {
  engineering: 1;
}

export interface EnvMachine {
  system: EnvSystem;
  runtimes?: EnvSection;
  packages?: EnvSection;
  build?: EnvSection;
  quality?: EnvSection;
  mutation?: EnvSection;
  browsers?: EnvSection;
  databases?: EnvSection;
  containers?: EnvSection;
}

export interface EnvSystem {
  status: 'complete' | 'error';
  os?: string;
  arch?: string;
  cores?: number;
  ramTotalGb?: number;
  ramFreeGb?: number;
}

export interface EnvSection {
  status: 'complete' | 'incomplete';
  tools: Record<string, EnvTool>;
}

export interface EnvTool {
  present: boolean;
  version?: string;
  status: EnvToolStatus;
}

export interface EnvProject {
  status: 'complete';
  files: EnvProjectFile[];
  tools: Record<string, EnvProjectTool>;
  test: EnvTestCommand | null;
}

export interface EnvProjectFile {
  name: string;
  sha256?: string;
}

export interface EnvProjectTool {
  present: boolean;
}

export interface EnvTestCommand {
  command: string;
  why: string;
}

export interface EnvRecommendations {
  test: EnvRecommendation;
  mutation: EnvRecommendation;
  e2e: EnvRecommendation;
  safari?: string;
  testDb: EnvTestDb;
  parallelAgents: number;
  ramFreeGb?: number;
  docker: 'présent, jamais par défaut' | 'absent';
}

export interface EnvRecommendation {
  kind: EnvRecommendationKind;
  tool?: string;
  command?: string;
  why?: string;
  reason?: string;
  note?: string;
  downloadMb?: number;
  consent?: boolean;
  browser?: 'chrome' | 'edge' | 'firefox' | 'webkit';
  channel?: string | null;
}

export interface EnvTestDb {
  local: string[];
  fallback: 'sqlite';
  note: string;
}

export interface EnvLimitation {
  area: string;
  reason: string;
}
