const sshResult = $input.first().json;

// Guard: SSH command failed (non-zero exit code)
if (sshResult.code !== 0) {
  throw new Error(
    `yt-dlp failed with exit code ${sshResult.code}. ` +
    `stderr: ${(sshResult.stderr || '').slice(0, 300)}. ` +
    `stdout: ${(sshResult.stdout || '').slice(0, 300)}`
  );
}

const stdout = sshResult.stdout || '';
const webhookBody = $('Webhook').first().json.body;

// Parse metadata line
const metaMatch = stdout.match(/META:([^\n]+)/);
if (!metaMatch) throw new Error('yt-dlp metadata not found. stdout: ' + stdout.slice(0, 300));

const parts = metaMatch[1].split('|||');
const videoId = (parts[0] || '').trim();
const title = (parts[1] || '').trim();
const channelName = (parts[2] || '').trim();
const uploadDate = (parts[3] || '').trim();
const duration = parseInt(parts[4] || '0') || 0;

// Extract transcript (everything after separator)
const sepIdx = stdout.indexOf('---TRANSCRIPT---\n');
let transcript = null;
let transcriptAvailable = false;

if (sepIdx >= 0) {
  const raw = stdout.slice(sepIdx + '---TRANSCRIPT---\n'.length).trim();
  if (raw && raw !== 'TRANSCRIPT_UNAVAILABLE') {
    transcript = raw;
    transcriptAvailable = true;
  }
}

return [{
  json: {
    videoId,
    title,
    channelName,
    uploadDate,
    duration,
    transcript,
    transcriptAvailable,
    submissionId: webhookBody.submission_id,
    submissionUrl: webhookBody.url,
    submissionSource: webhookBody.source,
    annotations: webhookBody.annotations || null
  }
}];
