/**
 * Business Process Reference Framework Variants
 *
 * Each variant defines the stages a business idea is evaluated against
 * during gap analysis (Phase 02 ANALYZE). The variant is selected based
 * on the idea's business_model_type → framework_variant mapping.
 */

export interface FrameworkStage {
  name: string;
  description: string;
  keyQuestions: string[];
}

export interface FrameworkVariant {
  key: string;
  label: string;
  stages: FrameworkStage[];
}

// ---------------------------------------------------------------------------
// Default — 8 core stages (service, other)
// ---------------------------------------------------------------------------
const defaultStages: FrameworkStage[] = [
  {
    name: 'Market & Audience',
    description: 'Identifying the target customer, their pain points, and where they congregate.',
    keyQuestions: [
      'Who specifically is the customer?',
      'What is their acute pain point?',
      'Where do they already congregate (online and offline)?',
      'What are they currently paying for alternatives?',
      'Market size and competition intensity?',
    ],
  },
  {
    name: 'Offer Design',
    description: 'Defining what is sold, pricing, value proposition, and differentiation.',
    keyQuestions: [
      'What exactly is being sold or provided?',
      'What is the pricing model and specific price point?',
      'What is the value proposition in one sentence?',
      'What is the unique mechanism or differentiator?',
      'What does the deliverable/product actually look like?',
    ],
  },
  {
    name: 'Traffic & Attention',
    description: 'How the business gets in front of the target audience.',
    keyQuestions: [
      'How do you get in front of the target audience?',
      'Paid vs. organic vs. outbound — which channels specifically?',
      'What is the cost per impression/click/lead?',
      'What volume is needed to hit revenue targets?',
      'What is the content/creative strategy?',
    ],
  },
  {
    name: 'Capture & Conversion',
    description: 'Turning attention into leads and leads into customers.',
    keyQuestions: [
      'How do you turn attention into a lead? (Landing page, opt-in, DM, call?)',
      'What is the conversion mechanism? (Sales page, call, demo, trial?)',
      'What is the expected conversion rate?',
      'What objections need to be handled?',
      'What is the follow-up sequence for non-converters?',
    ],
  },
  {
    name: 'Delivery & Fulfillment',
    description: 'How the product or service is actually delivered to the customer.',
    keyQuestions: [
      'How is the product/service actually delivered?',
      'What is the timeline from purchase to delivery?',
      'What tools/systems are needed?',
      'What does the customer experience look like step by step?',
      'What are the quality control mechanisms?',
    ],
  },
  {
    name: 'Operations & Infrastructure',
    description: 'Tools, tech stack, costs, legal requirements, and scaling bottlenecks.',
    keyQuestions: [
      'What tools and platforms are needed?',
      'What does the tech stack look like?',
      'What are the recurring costs?',
      'What legal/compliance requirements exist?',
      'What are the bottlenecks that limit scale?',
    ],
  },
  {
    name: 'Retention & Growth',
    description: 'Keeping customers, upselling, referrals, and compounding growth.',
    keyQuestions: [
      'How do you keep customers?',
      'What is the upsell/cross-sell strategy?',
      'How do you generate referrals?',
      'What is the expected lifetime value?',
      'How does the business compound over time?',
    ],
  },
  {
    name: 'Economics & Viability',
    description: 'Unit economics, break-even, capital requirements, and margins.',
    keyQuestions: [
      'What is the unit economics? (CAC vs. LTV)',
      'What is the break-even point?',
      'What startup capital is required?',
      'What is the time-to-first-revenue?',
      'What are the margin expectations?',
    ],
  },
];

// ---------------------------------------------------------------------------
// Default Supply — Default + Supply Chain (ecommerce)
// ---------------------------------------------------------------------------
const defaultSupplyStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  defaultStages[1], // Offer Design
  defaultStages[2], // Traffic & Attention
  defaultStages[3], // Capture & Conversion
  {
    name: 'Supply Chain & Inventory',
    description: 'Sourcing, inventory management, warehousing, and supply forecasting.',
    keyQuestions: [
      'Where and how is inventory sourced?',
      'What are the minimum order quantities and lead times?',
      'How are stock levels managed and forecasted?',
      'What warehouse/storage solution is used?',
      'What is the cost of goods sold (COGS) per unit?',
    ],
  },
  defaultStages[4], // Delivery & Fulfillment
  {
    name: 'Shipping & Logistics',
    description: 'Shipping providers, fulfillment methods, and returns handling.',
    keyQuestions: [
      'Which shipping providers and methods are used?',
      'What are shipping costs and how are they priced to customers?',
      'Is fulfillment in-house or third-party (3PL)?',
      'What is the returns/exchange policy and process?',
      'How are damaged/lost shipments handled?',
    ],
  },
  defaultStages[5], // Operations & Infrastructure
  defaultStages[6], // Retention & Growth
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// Content — Audience Building replaces Traffic; Community & Monetization
// replace Retention (content_creator)
// ---------------------------------------------------------------------------
const contentStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  defaultStages[1], // Offer Design
  {
    name: 'Audience Building',
    description: 'Platform selection, content cadence, growth loops, and discoverability.',
    keyQuestions: [
      'Which platform(s) are primary for audience growth?',
      'What is the content cadence and publishing schedule?',
      'What are the content pillars and themes?',
      'What growth loops drive organic discovery?',
      'What is the discoverability/SEO strategy?',
    ],
  },
  defaultStages[3], // Capture & Conversion
  defaultStages[4], // Delivery & Fulfillment
  defaultStages[5], // Operations & Infrastructure
  {
    name: 'Community & Engagement',
    description: 'Engagement metrics, community platform, member retention, and UGC.',
    keyQuestions: [
      'What engagement metrics are tracked?',
      'What community platform is used (Discord, Skool, etc.)?',
      'How is member retention measured and improved?',
      'How is user-generated content encouraged?',
      'What is the community moderation strategy?',
    ],
  },
  {
    name: 'Monetization Diversity',
    description: 'Multiple revenue streams: sponsorships, products, memberships, services.',
    keyQuestions: [
      'What are the primary and secondary revenue streams?',
      'Is there sponsorship/brand deal potential?',
      'What digital products can be created?',
      'Is there a membership or subscription model?',
      'How many revenue streams are needed for sustainability?',
    ],
  },
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// Platform — Two-sided acquisition + Trust & Safety (marketplace)
// ---------------------------------------------------------------------------
const platformStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  defaultStages[1], // Offer Design
  {
    name: 'Supply Acquisition',
    description: 'Getting providers, sellers, or creators onto the platform.',
    keyQuestions: [
      'Who are the supply-side participants?',
      'How do you recruit initial supply-side participants?',
      'What value proposition attracts supply to your platform?',
      'What onboarding friction exists for supply-side?',
      'What are the supply-side retention mechanisms?',
    ],
  },
  {
    name: 'Demand Acquisition',
    description: 'Getting buyers, consumers, or users onto the platform.',
    keyQuestions: [
      'Who are the demand-side participants?',
      'How do you acquire initial demand-side users?',
      'What channels drive demand-side acquisition?',
      'What is the cost of acquiring demand-side users?',
      'What is the demand-side onboarding experience?',
    ],
  },
  {
    name: 'Chicken-and-Egg Strategy',
    description: 'Which side to seed first and how to bootstrap with low liquidity.',
    keyQuestions: [
      'Which side of the marketplace do you seed first?',
      'How do you create enough value with low initial liquidity?',
      'What is the minimum viable supply to attract demand?',
      'What subsidies or incentives bootstrap early participation?',
      'What is the path to achieving network effects?',
    ],
  },
  defaultStages[3], // Capture & Conversion
  defaultStages[4], // Delivery & Fulfillment
  {
    name: 'Trust & Safety',
    description: 'Dispute resolution, fraud prevention, and quality control.',
    keyQuestions: [
      'How are disputes between parties resolved?',
      'What fraud prevention measures are in place?',
      'How is quality of listings/services maintained?',
      'What rating/review system exists?',
      'What are the platform rules and enforcement mechanisms?',
    ],
  },
  defaultStages[5], // Operations & Infrastructure
  defaultStages[6], // Retention & Growth
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// SaaS — Onboarding + Churn/Expansion (saas)
// ---------------------------------------------------------------------------
const saasStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  defaultStages[1], // Offer Design
  defaultStages[2], // Traffic & Attention
  defaultStages[3], // Capture & Conversion
  {
    name: 'Onboarding & Activation',
    description: 'Time-to-value, activation milestones, and guided vs. self-serve onboarding.',
    keyQuestions: [
      'What is the time-to-value for new users?',
      'What are the key activation milestones?',
      'Is onboarding self-serve, guided, or hybrid?',
      'What is the free trial or freemium strategy?',
      'What % of sign-ups reach the activation milestone?',
    ],
  },
  defaultStages[4], // Delivery & Fulfillment
  defaultStages[5], // Operations & Infrastructure
  {
    name: 'Churn Analysis & Retention',
    description: 'Churn rate targets, churn reasons, and re-engagement strategies.',
    keyQuestions: [
      'What is the target monthly/annual churn rate?',
      'What are the top reasons users churn?',
      'What re-engagement sequences exist for at-risk users?',
      'How is product stickiness measured?',
      'What is the net revenue retention rate?',
    ],
  },
  {
    name: 'Expansion Revenue',
    description: 'Upsell triggers, usage-based pricing, and seat expansion.',
    keyQuestions: [
      'What triggers upsell from free/basic to paid/premium?',
      'Is there usage-based pricing that grows with the customer?',
      'How does seat-based expansion work?',
      'What is the expansion revenue as % of total revenue?',
      'What is the average revenue per account trajectory?',
    ],
  },
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// Community — Community building precedes monetization (community)
// ---------------------------------------------------------------------------
const communityStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  {
    name: 'Community Vision & Identity',
    description: 'Defining the community purpose, values, and identity that attracts members.',
    keyQuestions: [
      'What shared purpose or identity unites the community?',
      'What transformation or outcome do members seek?',
      'How is the community positioned vs. existing alternatives?',
      'What is the community manifesto or founding narrative?',
      'What norms and values define membership?',
    ],
  },
  {
    name: 'Community Platform & Infrastructure',
    description: 'Choosing and setting up the community platform and tooling.',
    keyQuestions: [
      'Which platform hosts the community (Discord, Skool, Circle, etc.)?',
      'What is the content/interaction structure?',
      'How are members onboarded?',
      'What moderation tools and processes exist?',
      'What engagement features drive repeated visits?',
    ],
  },
  {
    name: 'Member Acquisition & Growth',
    description: 'How new members discover and join the community.',
    keyQuestions: [
      'What channels bring new members in?',
      'What is the referral/invite mechanism?',
      'What content or events attract new members?',
      'What is the cost per new member?',
      'What is the community growth rate target?',
    ],
  },
  {
    name: 'Engagement & Trust Building',
    description: 'Building trust and engagement before monetization.',
    keyQuestions: [
      'What engagement metrics indicate a healthy community?',
      'How is trust built between members and with leadership?',
      'What member milestones indicate deep engagement?',
      'How are power users identified and empowered?',
      'What is the average time-to-trust before purchase readiness?',
    ],
  },
  {
    name: 'Monetization Strategy',
    description: 'Revenue model that aligns with community values and trust level.',
    keyQuestions: [
      'What is the primary monetization model (membership, courses, events)?',
      'How does pricing align with community values?',
      'What free-to-paid conversion path exists?',
      'What % of members are expected to convert to paid?',
      'How is monetization introduced without damaging trust?',
    ],
  },
  defaultStages[4], // Delivery & Fulfillment
  defaultStages[5], // Operations & Infrastructure
  defaultStages[6], // Retention & Growth
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// DevTool — Developer Experience + Commercial Conversion (devtool)
// ---------------------------------------------------------------------------
const devtoolStages: FrameworkStage[] = [
  defaultStages[0], // Market & Audience
  defaultStages[1], // Offer Design
  {
    name: 'Developer Experience',
    description: 'API quality, documentation, SDKs, and developer education.',
    keyQuestions: [
      'What is the developer onboarding experience (time to hello world)?',
      'How comprehensive is the documentation?',
      'What SDKs and language support exist?',
      'What developer education content is available?',
      'How is developer feedback collected and acted on?',
    ],
  },
  {
    name: 'Adoption & Distribution',
    description: 'How developers discover and start using the tool.',
    keyQuestions: [
      'How do developers discover the tool (GitHub, HN, search)?',
      'Is there an open-source version or free tier?',
      'What developer communities amplify awareness?',
      'What integration points exist with popular tools/frameworks?',
      'What is the organic adoption growth rate?',
    ],
  },
  {
    name: 'Community & Ecosystem',
    description: 'Developer community, contributions, and ecosystem building.',
    keyQuestions: [
      'How are community contributions managed?',
      'What is the governance model for open-source components?',
      'How is the plugin/extension ecosystem supported?',
      'What community channels exist (Discord, forums, Slack)?',
      'How do community advocates/champions emerge?',
    ],
  },
  {
    name: 'Commercial Conversion',
    description: 'Converting free/open-source users to paying customers.',
    keyQuestions: [
      'What features differentiate free from paid?',
      'What usage thresholds trigger commercial need?',
      'How is the transition from free to paid managed?',
      'What is the conversion rate from free to paid users?',
      'What enterprise features drive larger deals?',
    ],
  },
  defaultStages[5], // Operations & Infrastructure
  defaultStages[6], // Retention & Growth
  defaultStages[7], // Economics & Viability
];

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const VARIANTS: Record<string, FrameworkVariant> = {
  default: {
    key: 'default',
    label: 'Default (Service)',
    stages: defaultStages,
  },
  default_supply: {
    key: 'default_supply',
    label: 'E-commerce / Physical Product',
    stages: defaultSupplyStages,
  },
  content: {
    key: 'content',
    label: 'Content / Creator Business',
    stages: contentStages,
  },
  platform: {
    key: 'platform',
    label: 'Marketplace / Platform',
    stages: platformStages,
  },
  saas: {
    key: 'saas',
    label: 'SaaS / Digital Product',
    stages: saasStages,
  },
  community: {
    key: 'community',
    label: 'Community-Driven',
    stages: communityStages,
  },
  devtool: {
    key: 'devtool',
    label: 'Open-Source / Developer Tools',
    stages: devtoolStages,
  },
};

/** Returns the framework variant for the given key, falling back to 'default'. */
export function getFrameworkVariant(variantKey: string): FrameworkVariant {
  return VARIANTS[variantKey] ?? VARIANTS['default'];
}

/** All known variant keys. */
export const VARIANT_KEYS = Object.keys(VARIANTS);
