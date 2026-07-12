const N8N_API_URL = process.env.N8N_API_URL ?? 'http://localhost:5678/api/v1';
const N8N_API_KEY = process.env.N8N_API_KEY ?? '';

interface N8nWorkflowResponse {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export function buildDeployPayload(
  workflowJson: Record<string, unknown>,
  name: string,
): Record<string, unknown> {
  return {
    name,
    nodes: workflowJson.nodes ?? [],
    connections: workflowJson.connections ?? {},
    settings: workflowJson.settings ?? { executionOrder: 'v1' },
    active: false,
  };
}

export async function deployWorkflow(
  workflowJson: Record<string, unknown>,
  name: string,
): Promise<{ workflowId: string }> {
  const payload = buildDeployPayload(workflowJson, name);
  const res = await fetch(`${N8N_API_URL}/workflows`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-N8N-API-KEY': N8N_API_KEY,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n deploy failed (${res.status}): ${body}`);
  }
  const data = (await res.json()) as N8nWorkflowResponse;
  return { workflowId: data.id };
}

export async function activateWorkflow(workflowId: string): Promise<void> {
  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-N8N-API-KEY': N8N_API_KEY },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n activate failed (${res.status}): ${body}`);
  }
}

export async function deactivateWorkflow(workflowId: string): Promise<void> {
  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}/deactivate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-N8N-API-KEY': N8N_API_KEY },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n deactivate failed (${res.status}): ${body}`);
  }
}

export async function updateWorkflow(
  workflowId: string,
  workflowJson: Record<string, unknown>,
  name: string,
): Promise<void> {
  const payload = buildDeployPayload(workflowJson, name);
  const res = await fetch(`${N8N_API_URL}/workflows/${workflowId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-N8N-API-KEY': N8N_API_KEY },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`n8n update workflow failed (${res.status}): ${body}`);
  }
}

export async function getCredentialTypes(): Promise<string[]> {
  const res = await fetch(`${N8N_API_URL}/credentials`, {
    headers: { 'X-N8N-API-KEY': N8N_API_KEY },
  });
  if (!res.ok) {
    console.error(`Failed to fetch n8n credentials: ${res.status}`);
    return [];
  }
  const data = (await res.json()) as { data: Array<{ type: string }> };
  return [...new Set(data.data.map((c) => c.type))];
}
