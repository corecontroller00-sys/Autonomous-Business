import { z } from 'zod';

export const submissionInputSchema = z.object({
  url: z.string().url({ message: 'Must be a valid URL' }),
  source: z.string().default('human'),
  annotations: z.string().optional(),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;

export const reviewActionSchema = z.object({
  action: z.enum(['approve', 'reject']),
  reason: z.string().optional(),
});

export type ReviewAction = z.infer<typeof reviewActionSchema>;
