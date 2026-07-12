import postgres from 'postgres';
import 'dotenv/config';

const sql = postgres(process.env.DATABASE_URL);

const tools = [
  {
    tool_name: 'google_sheets',
    n8n_node_type: 'n8n-nodes-base.googleSheets',
    capabilities: JSON.stringify(['create_spreadsheet', 'read_rows', 'write_rows', 'append_rows', 'update_rows']),
    credential_key: 'googleSheetsOAuth2Api',
    description: 'Google Sheets — create, read, write, and manage spreadsheets',
    config_template: JSON.stringify({ operation: 'append', sheetName: 'Sheet1' }),
  },
  {
    tool_name: 'gmail',
    n8n_node_type: 'n8n-nodes-base.gmail',
    capabilities: JSON.stringify(['send_email', 'read_email', 'create_draft', 'add_label']),
    credential_key: 'gmailOAuth2',
    description: 'Gmail — send and manage emails',
    config_template: JSON.stringify({ operation: 'send' }),
  },
  {
    tool_name: 'http_request',
    n8n_node_type: 'n8n-nodes-base.httpRequest',
    capabilities: JSON.stringify(['get', 'post', 'put', 'patch', 'delete']),
    credential_key: null,
    description: 'Generic HTTP Request — call any REST API',
    config_template: JSON.stringify({ method: 'GET' }),
  },
  {
    tool_name: 'stripe',
    n8n_node_type: 'n8n-nodes-base.stripe',
    capabilities: JSON.stringify(['create_product', 'create_price', 'create_checkout_session', 'list_charges']),
    credential_key: 'stripeApi',
    description: 'Stripe — payments, products, and checkout',
    config_template: JSON.stringify({ resource: 'charge', operation: 'getAll' }),
  },
  {
    tool_name: 'slack',
    n8n_node_type: 'n8n-nodes-base.slack',
    capabilities: JSON.stringify(['send_message', 'update_message', 'upload_file', 'create_channel']),
    credential_key: 'slackOAuth2Api',
    description: 'Slack — messaging and notifications',
    config_template: JSON.stringify({ operation: 'post', channel: '#general' }),
  },
  {
    tool_name: 'webhook',
    n8n_node_type: 'n8n-nodes-base.webhook',
    capabilities: JSON.stringify(['receive_http']),
    credential_key: null,
    description: 'Webhook trigger — receive incoming HTTP requests',
    config_template: JSON.stringify({ httpMethod: 'POST' }),
  },
  {
    tool_name: 'schedule',
    n8n_node_type: 'n8n-nodes-base.scheduleTrigger',
    capabilities: JSON.stringify(['cron', 'interval']),
    credential_key: null,
    description: 'Schedule trigger — run workflows on a timer',
    config_template: JSON.stringify({ rule: { interval: [{ field: 'hours', hoursInterval: 24 }] } }),
  },
  {
    tool_name: 'code',
    n8n_node_type: 'n8n-nodes-base.code',
    capabilities: JSON.stringify(['javascript', 'python']),
    credential_key: null,
    description: 'Code node — custom JavaScript/Python logic',
    config_template: JSON.stringify({ language: 'javaScript', mode: 'runOnceForAllItems' }),
  },
  {
    tool_name: 'if',
    n8n_node_type: 'n8n-nodes-base.if',
    capabilities: JSON.stringify(['conditional_branch']),
    credential_key: null,
    description: 'IF node — conditional branching',
    config_template: JSON.stringify({}),
  },
  {
    tool_name: 'set',
    n8n_node_type: 'n8n-nodes-base.set',
    capabilities: JSON.stringify(['transform_data', 'set_values']),
    credential_key: null,
    description: 'Set/Edit Fields — transform and map data',
    config_template: JSON.stringify({ mode: 'manual' }),
  },
];

async function seed() {
  for (const tool of tools) {
    await sql`
      INSERT INTO tool_registry (tool_name, n8n_node_type, capabilities, credential_key, description, config_template)
      VALUES (${tool.tool_name}, ${tool.n8n_node_type}, ${tool.capabilities}::jsonb, ${tool.credential_key}, ${tool.description}, ${tool.config_template}::jsonb)
      ON CONFLICT (tool_name) DO UPDATE SET
        n8n_node_type = EXCLUDED.n8n_node_type,
        capabilities = EXCLUDED.capabilities,
        credential_key = EXCLUDED.credential_key,
        description = EXCLUDED.description,
        config_template = EXCLUDED.config_template
    `;
  }
  console.log(`Seeded ${tools.length} tools into tool_registry`);
  await sql.end();
}

seed().catch(console.error);
