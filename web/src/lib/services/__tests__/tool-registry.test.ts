import { describe, it, expect } from 'vitest';
import { assessStepAutomation, type ToolRegistryEntry } from '../tool-registry';

describe('assessStepAutomation', () => {
  it('returns ready when tool and credential available', () => {
    const result = assessStepAutomation(
      { action: 'Create Google Sheet with headers', toolsRequired: ['Google Sheets'] },
      [{ toolName: 'google_sheets', capabilities: ['create_spreadsheet', 'write_rows'], credentialKey: 'googleSheetsOAuth2Api', active: true }],
      ['googleSheetsOAuth2Api'],
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('google_sheets');
    expect(result.credentialAvailable).toBe(true);
    expect(result.status).toBe('ready');
  });

  it('returns needs_setup when tool exists but credential missing', () => {
    const result = assessStepAutomation(
      { action: 'Send Slack notification', toolsRequired: ['Slack'] },
      [{ toolName: 'slack', capabilities: ['send_message'], credentialKey: 'slackOAuth2Api', active: true }],
      [],
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('slack');
    expect(result.credentialAvailable).toBe(false);
    expect(result.status).toBe('needs_setup');
  });

  it('returns manual when no matching tool found', () => {
    const result = assessStepAutomation(
      { action: 'Go door to door selling', toolsRequired: ['Legs'] },
      [{ toolName: 'google_sheets', capabilities: ['create_spreadsheet'], credentialKey: 'googleSheetsOAuth2Api', active: true }],
      [],
    );
    expect(result.automatable).toBe(false);
    expect(result.matchedTool).toBeNull();
    expect(result.status).toBe('manual');
  });

  it('matches tools case-insensitively', () => {
    const result = assessStepAutomation(
      { action: 'Send email', toolsRequired: ['GMAIL', 'google sheets'] },
      [{ toolName: 'gmail', capabilities: ['send_email'], credentialKey: 'gmailOAuth2', active: true }],
      ['gmailOAuth2'],
    );
    expect(result.automatable).toBe(true);
    expect(result.matchedTool).toBe('gmail');
  });
});
