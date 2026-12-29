export type FindingStatus =
  'detected' | 'needs_investigation' | 'validated' | 'reproduced' | 'false_positive';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

/** The word that always stands beside a marker, and what the state means. */
export const STATUS: Record<FindingStatus, { label: string; meaning: string; path: string }> = {
  detected: {
    label: 'Detected',
    meaning: 'A check flagged it. Nothing has tested the claim yet.',
    path: 'Wide, diffuse beam',
  },
  needs_investigation: {
    label: 'Needs investigation',
    meaning: 'Part of the path has no evidence.',
    path: 'Diffuse beam, broken where evidence is missing',
  },
  validated: {
    label: 'Validated',
    meaning: 'The path from source to sink holds up on review.',
    path: 'Narrow, sharp beam',
  },
  reproduced: {
    label: 'Reproduced',
    meaning: 'The flaw was triggered in isolation.',
    path: 'Narrow white beam',
  },
  false_positive: {
    label: 'False positive',
    meaning: 'Something on the path refutes the claim.',
    path: 'Beam scatters and stops',
  },
};

export const SEVERITY: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};
