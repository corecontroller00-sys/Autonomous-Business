/**
 * Development-only seed data. NOT required for the application to function.
 * Run with: npm run db:seed-dev
 * Creates sample submissions and mock idea models for UI testing.
 */
import { db } from './connection';
import { submissions, ideaModels, claimedProcessSteps, claimedMetrics, categoryTags, assumptions } from './schema';

if (process.env.NODE_ENV === 'production') {
  console.error('FATAL: db:seed-dev is disabled in production.');
  process.exit(1);
}

async function seedDev() {
  console.log('Seeding development data...');

  // Sample submission
  const [submission] = await db
    .insert(submissions)
    .values({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      source: 'human',
      status: 'ingested',
      submittedBy: 'dev-user',
      annotations: 'Sample video for UI testing',
    })
    .returning();

  console.log('Created submission:', submission.id);

  // Sample idea model
  const [idea] = await db
    .insert(ideaModels)
    .values({
      submissionId: submission.id,
      ideaNumber: 1,
      totalIdeasInSource: 1,
      sourceUrl: submission.url,
      sourceCreator: 'Dev Channel',
      sourceType: 'youtube_video',
      videoId: 'dQw4w9WgXcQ',
      businessModelType: 'service',
      classificationConfidence: '0.85',
      summary: 'A sample service business idea for development testing purposes.',
      timeSensitivity: 'evergreen',
    })
    .returning();

  console.log('Created idea model:', idea.id);

  // Sample process steps
  await db.insert(claimedProcessSteps).values([
    {
      ideaModelId: idea.id,
      stepNumber: 1,
      description: 'Set up your service offering and pricing',
      category: 'pricing',
      citationQuote: 'Start by deciding what you will charge for your service',
      confidence: '0.90',
    },
    {
      ideaModelId: idea.id,
      stepNumber: 2,
      description: 'Build a simple landing page',
      category: 'infrastructure',
      citationQuote: 'You need a website to accept clients',
      confidence: '0.85',
    },
  ]);

  // Sample metrics
  await db.insert(claimedMetrics).values([
    {
      ideaModelId: idea.id,
      metricName: 'monthly_revenue',
      value: '$5,000/month',
      citation: 'I was making five grand a month within 90 days',
    },
  ]);

  // Sample category tags
  await db.insert(categoryTags).values([
    { ideaModelId: idea.id, tag: 'freelancing' },
    { ideaModelId: idea.id, tag: 'service-business' },
  ]);

  // Sample assumptions
  await db.insert(assumptions).values([
    {
      ideaModelId: idea.id,
      statement: 'Clients will pay premium rates without portfolio',
      riskLevel: 'high',
      yourContext: 'You may need 2-3 low-rate projects first to build proof',
    },
  ]);

  console.log('Development seed complete.');
  process.exit(0);
}

seedDev().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
