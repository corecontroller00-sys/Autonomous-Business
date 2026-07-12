export interface ToolRegistryEntry {
  toolName: string;
  capabilities: string[];
  credentialKey: string | null;
  active: boolean;
}

export interface PlaybookStepInput {
  action: string;
  toolsRequired: string[];
}

export interface StepAssessment {
  automatable: boolean;
  matchedTool: string | null;
  credentialAvailable: boolean;
  status: 'ready' | 'needs_setup' | 'manual';
  reason: string;
}

export function assessStepAutomation(
  step: PlaybookStepInput,
  tools: ToolRegistryEntry[],
  availableCredentials: string[],
): StepAssessment {
  for (const required of step.toolsRequired) {
    const normalizedRequired = required.toLowerCase().replace(/[_\s-]/g, '');
    const match = tools.find((t) => {
      const normalizedName = t.toolName.toLowerCase().replace(/[_\s-]/g, '');
      return normalizedName === normalizedRequired || normalizedRequired.includes(normalizedName);
    });

    if (match && match.active) {
      const hasCredential = !match.credentialKey || availableCredentials.includes(match.credentialKey);
      return {
        automatable: true,
        matchedTool: match.toolName,
        credentialAvailable: hasCredential,
        status: hasCredential ? 'ready' : 'needs_setup',
        reason: hasCredential
          ? `Can be automated via ${match.toolName}`
          : `Tool ${match.toolName} available but credential "${match.credentialKey}" not configured`,
      };
    }
  }

  return {
    automatable: false,
    matchedTool: null,
    credentialAvailable: false,
    status: 'manual',
    reason: `No matching tool found for: ${step.toolsRequired.join(', ')}`,
  };
}

export function assessPlaybookAutomation(
  steps: PlaybookStepInput[],
  tools: ToolRegistryEntry[],
  availableCredentials: string[],
): StepAssessment[] {
  return steps.map((step) => assessStepAutomation(step, tools, availableCredentials));
}
