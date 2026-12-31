import { envId } from '@/lib/env-ids'

// One-time services an agency can request without going through Stripe
// checkout (audits, design work, etc.). Each maps to its Internal Ops List --
// that's where the intake questions (Custom Fields) live, and where the
// paired internal task gets created for the team to pick up. If templateId
// is set, the internal task is created from that ClickUp Task Template
// (checklist/description included) instead of created blank.
//
// fieldIds is an explicit allow-list of which of that List's Custom Fields
// are this service's intake questions. This is necessary because ClickUp
// does NOT cleanly scope a Custom Field to a single List -- fields can show
// up on other Lists in the same Space/Folder too (confirmed empirically: a
// field created for one service leaked onto a sibling service's form).
// Editing a question's wording/type/options still happens in ClickUp; this
// list just says which of them belong to this particular form.
export type ServiceDef = {
  key: string
  label: string
  internalListId: string
  templateId?: string
  fieldIds: string[]
  sections?: FieldSection[]
}

// The Custom Field (shared across every List in the Internal Ops > One-Time
// Projects folder -- created once, ClickUp reuses it by name for every List
// it's added to) that holds a task's current total credit cost. The team
// edits this directly in ClickUp to add/lower a task's cost after the fact;
// the ClickUp webhook reconciles the difference against credit_charges (see
// reconcileTaskCost in lib/credits.ts).
export const CREDIT_COST_FIELD_ID = envId('d3a43790-4712-4aba-bd9c-40bcfeb3952f')

// Shared across every List in BOTH the "Good Idea Clients" and "Internal Ops"
// spaces (created once, scoped to those two spaces only) -- holds the plain
// text name of the agency a task belongs to. A short_text field, not a
// dropdown: ClickUp's API has no way to add a dropdown option
// programmatically (confirmed -- there's a create-field and a delete-field
// endpoint, nothing to edit an existing field's options), so a dropdown would
// need a human to add a new option by hand every time a new agency signs up.
// Text keeps this fully automated since only this app ever writes to it.
export const AGENCY_FIELD_ID = envId('27810910-acdc-42b0-a3ac-95b85828976c')

// Every internal task's name, across every List in the Internal Ops space --
// so the team can tell an internal task apart from its client-facing
// counterpart in the "Good Idea Clients" space at a glance, without opening
// it. Applied both at creation (submitServiceRequest, submitManagedServiceIntake)
// and via a one-off backfill script over every existing internal task.
export function buildInternalTaskName(taskType: string, agencyName: string, clientName: string): string {
  return `INTERNAL: ${taskType} - ${agencyName} - ${clientName}`
}

// Optional grouping for a long intake form -- purely a rendering concern
// (see lib/forms-builtin.ts), so the fields inside still must also appear in
// fieldIds above. Kept as a separate list rather than deriving fieldIds from
// this, so a field can still be included even if a service ever wants it
// ungrouped.
export type FieldSection = { title: string; fieldIds: string[] }

// A one-time service also carries its base credit cost -- deducted from the
// agency's credit bank when the request is submitted (see
// dashboard/request/[key]/actions.ts). The team can raise or lower a given
// task's actual cost later via the Credit Cost field in ClickUp; only the
// difference from this base gets charged/refunded (reconcileTaskCost).
export type OneTimeServiceDef = ServiceDef & {
  baseCreditCost: number
  // Intake questions the agency may leave blank (all others are required).
  optionalFieldIds?: string[]
}

// PPC Account Audit intake -- mirrors the standalone "Audit Intake" form
// (agency name/email/website are skipped here since the platform already
// knows who's asking; everything else matches its pages 2-6 1:1).
const PPC_AUDIT_SECTIONS: FieldSection[] = [
  {
    title: 'About Your Agency',
    fieldIds: [
      '2b376e76-e730-4bb4-8090-fee40af9c582', // Monthly Google Ads Spend
      'c7e47d37-d27a-4bc8-9f0b-56857099d5f9', // Client Accounts Managed
      '2ea64bc0-86f8-4a77-b072-12fd722acd53', // Currently Outsourcing PPC?
      'a9358ca9-eca6-457d-931a-88e702d3ff35', // Primary Goal with PPC Support
    ],
  },
  {
    title: 'Account Details',
    fieldIds: [
      '0da31b43-7299-4c84-8218-ff618751525f', // Google Ads Account to Audit
      'a32fb8fb-05f4-4bab-8f12-a0527fc2d33d', // Anything Important We Should Know?
    ],
  },
  {
    title: 'Where do you think the account may be underperforming? — Performance',
    fieldIds: ['d9257a9b-5594-43b4-ae25-2f39e36fb2f2'], // Performance Issues
  },
  {
    title: 'Targeting',
    fieldIds: ['73013423-fa58-46c0-a8d9-6968fc44bd58'], // Targeting Issues
  },
  {
    title: 'Account Structure & Optimization',
    fieldIds: ['8a139a1c-ab07-4073-b13f-ef0ed5f19f72'], // Account Structure & Optimization Issues
  },
  {
    title: 'Ads & Creative',
    fieldIds: ['a30177e8-bf72-4597-9fa4-06f4ce5e7036'], // Ads & Creative Issues
  },
  {
    title: 'Funnel',
    fieldIds: ['59cf995c-d56a-4aaa-bec2-8aa24e9536ba'], // Funnel Issues
  },
  {
    title: 'Tracking',
    fieldIds: ['d97add94-48b5-4a53-8cf0-3c59096f4f9a'], // Tracking Issues
  },
  {
    title: 'Management Issues',
    fieldIds: ['d771944a-f9b2-4628-b726-87585d517f16'], // Management Issues
  },
  {
    title: 'Current Management',
    fieldIds: ['fc0c29f6-131c-4f84-8efb-5560097d95d0'], // Current Management Setup
  },
  {
    title: 'Access for the Audit',
    fieldIds: ['db4b6770-6f05-43a1-a3bc-1b4cf353308d'], // Access Granted for Audit?
  },
]
const PPC_AUDIT_FIELD_IDS = PPC_AUDIT_SECTIONS.flatMap((s) => s.fieldIds)

// Shared intake questions for the creative services (Static Ad Set, Carousel
// Ad, Video Ad). A brief document can also be attached via the form's upload.
const CREATIVE_BRIEF_START = [
  '7b08cd29-5dd1-41c5-a604-5e2c9116bf87', // What do you need?
]
const CREATIVE_BRIEF_END = [
  '9369f88c-9e1d-47b7-af22-9061927aef8d', // Brand assets (link ...)
  '4bd73c45-1c27-4c9f-a016-bb27ef92ede2', // Ad copy and call to action
  '3d3be83f-2919-4c39-acc8-2580d69f2869', // Examples you like
  '48aa015f-41b0-460f-80f3-51265b6dc240', // Needed by
]
const CREATIVE_OPTIONAL_FIELD_IDS = [
  '3d3be83f-2919-4c39-acc8-2580d69f2869', // Examples you like
  '48aa015f-41b0-460f-80f3-51265b6dc240', // Needed by
]

const ONE_TIME_SERVICES_BASE: OneTimeServiceDef[] = [
  {
    key: 'consulting-30',
    label: 'Consulting (30 min)',
    internalListId: '901419012372',
    baseCreditCost: 1,
    fieldIds: [],
  },
  {
    key: 'ad-idea',
    label: 'Ad Idea',
    internalListId: '901419012373',
    baseCreditCost: 1,
    fieldIds: [],
  },
  // Creative services share one intake. The ClickUp "Where will the ads run?"
  // multi-select has a different field id on each List; the rest are shared.
  {
    key: 'static-ad-set',
    label: 'Static Ad Set',
    internalListId: '901422245011',
    baseCreditCost: 1, // 2 variations in 1:1, 4:5 and 9:16
    fieldIds: [...CREATIVE_BRIEF_START, '0307921a-2ac3-4c2d-b83c-1c839c11a29b', ...CREATIVE_BRIEF_END],
    optionalFieldIds: CREATIVE_OPTIONAL_FIELD_IDS,
  },
  {
    key: 'carousel-ad',
    label: 'Carousel Ad',
    internalListId: '901422245012',
    baseCreditCost: 2, // 1 version, up to 6 slides
    fieldIds: [...CREATIVE_BRIEF_START, '6227b44b-690e-45e5-b8d3-86261daf37c4', ...CREATIVE_BRIEF_END],
    optionalFieldIds: CREATIVE_OPTIONAL_FIELD_IDS,
  },
  {
    key: 'video-ad',
    label: 'Video Ad',
    internalListId: '901422245013',
    baseCreditCost: 2, // 1 version, up to 30 seconds, in 1:1, 4:5 and 9:16
    fieldIds: [...CREATIVE_BRIEF_START, '7075dddc-f77f-41ac-9b2f-a320af678cc1', ...CREATIVE_BRIEF_END],
    optionalFieldIds: CREATIVE_OPTIONAL_FIELD_IDS,
  },
  {
    key: 'ppc-account-audit',
    label: 'PPC Account Audit',
    internalListId: '901418382325',
    templateId: 't-86bb24h91',
    baseCreditCost: 4,
    fieldIds: PPC_AUDIT_FIELD_IDS,
    sections: PPC_AUDIT_SECTIONS,
  },
  {
    key: 'basic-tracking-setup',
    label: 'Basic Tracking Setup',
    internalListId: '901419012375',
    baseCreditCost: 4,
    fieldIds: [],
  },
  {
    key: 'advanced-tracking-setup',
    label: 'Advanced Tracking Setup',
    internalListId: '901419012376',
    baseCreditCost: 6,
    fieldIds: [],
  },
  {
    key: 'ppc-account-setup',
    label: 'PPC Account Set Up',
    internalListId: '901419012377',
    baseCreditCost: 6,
    fieldIds: [],
  },
]

// The definitions above hold PRODUCTION ids. In another environment (staging)
// each one is translated to that environment's own id, once, here, so nothing
// downstream has to know. In production envId() returns every id unchanged.
//
// A key is only set when the service already had it, so a service without a
// template (or sections, or optional fields) comes out exactly as it went in,
// with no extra empty keys. A test compares the whole catalog against the
// untranslated original to keep that true.
function resolveService<T extends ServiceDef & { optionalFieldIds?: string[] }>(s: T): T {
  const out: ServiceDef & { optionalFieldIds?: string[] } = {
    ...s,
    internalListId: envId(s.internalListId),
    fieldIds: s.fieldIds.map(envId),
  }
  if (s.templateId) out.templateId = envId(s.templateId)
  if (s.sections) out.sections = s.sections.map((sec) => ({ ...sec, fieldIds: sec.fieldIds.map(envId) }))
  if (s.optionalFieldIds) out.optionalFieldIds = s.optionalFieldIds.map(envId)
  return out as T
}

export const ONE_TIME_SERVICES: OneTimeServiceDef[] = ONE_TIME_SERVICES_BASE.map(resolveService)

export function getServiceByKey(key: string): OneTimeServiceDef | undefined {
  return ONE_TIME_SERVICES.find((s) => s.key === key)
}

// Recurring/managed services -- same shape and same "why fieldIds is an
// allow-list" reasoning as ONE_TIME_SERVICES above, but keyed by Stripe
// Price id (that's the only stable identifier we have coming out of
// Checkout) instead of a hand-picked slug. clientTaskName is what shows up
// on the client's own List once intake is submitted, with status "ongoing"
// -- matching the existing "Ongoing Services" card convention.
export type ManagedServiceDef = ServiceDef & {
  priceId: string
  clientTaskName: string
  // Set when this service's project is named the same as another service's: a
  // client can already have that project, so "has the form been sent in?" must
  // be answered by the saved submission, not by looking for the project name.
  trackIntakeBySubmission?: boolean
}

// PPC Management intake -- grouped to match the flow of the original WL PPC
// client onboarding form: who they are, then the business, then their
// customers/competition, then goals/budget, then campaign specifics, then
// catch-all, then the access checklist last.
const PPC_MANAGEMENT_LIST_ID = '901418378713' // Recurring Services > PPC Management

const PPC_SECTIONS: FieldSection[] = [
  {
    title: 'Account Info',
    fieldIds: [
      // "Your Name" and "The name of your Client Company" are left out on purpose: ClickUp never
      // returned them for this form's list, so the live form has never shown them.
      '218cf45d-7ec2-4984-af38-4d595f5583d2', // Who is the contact person for this account?
      'e45f193c-26f1-4b40-b687-d8eb9420febf', // Email address for lead notifications
    ],
  },
  {
    title: 'Business Background',
    fieldIds: [
      '0b662f3d-79db-4b16-b3ed-2c0651bf91da', // How many years has the client been in business?
      'b0322111-ba6f-4593-ab4a-748afdf655e9', // Tell us about the business as if we had never heard of it
      '4d234b43-2ba1-4d4b-ab0e-443502c9728c', // What are the services you want to advertise?
      '741fa6b3-aab9-47da-b049-20b24da814d4', // Which of those services are the top 1-3 most profitable?
      '0321fa07-f378-4839-9891-857014475737', // What is the business specific value proposition?
      '38a3f02c-62ca-447f-8a35-a7c739a9e7d5', // Most distinguishing characteristics / what makes it stand out?
      '63db4bf2-5080-49f5-946c-6231580f52e6', // Do you have any awards or certifications?
    ],
  },
  {
    title: 'Customers & Competition',
    fieldIds: [
      'd107eaab-b33f-4d2e-a45c-8716d545b249', // Please describe your ideal customer profiles
      '2a378252-a5b0-47f9-b238-b249d3b59ab6', // What emotions/feelings do you want to create?
      '6c0554e3-6f9f-4640-b148-e211022d38d4', // Who are your top 5 competitors?
      '1006afdc-53c0-4340-8e3f-722e5a683bc4', // Do you offer any discounts?
      'a6cebe6f-bacf-4323-94c0-9bf0741ffa63', // Do you have any special offers or guarantees?
    ],
  },
  {
    title: 'Goals & Budget',
    fieldIds: [
      '30c88d8b-659d-4093-a013-8b76483730aa', // Current weekly leads/sales, and target?
      '858f26c4-3a20-459d-844b-248bf2e2b816', // How would you define success 3 months from now?
      'dfc13887-2e24-46ba-8050-7d8eea47792c', // What is the average monetary value of a new client?
      '0a61b680-cffe-4c6f-a3f3-578ae8f92172', // What is your target CPA?
      'aedfaf72-0775-44d6-8b21-e3a8917c2dfc', // What will be the monthly budget for the campaign?
    ],
  },
  {
    title: 'Campaign & Targeting',
    fieldIds: [
      'a79ce891-5809-4e48-aada-c9eb0fbd29b7', // Will the ads run on a schedule?
      'b33b669a-5ddd-4d70-88c8-d86d6684d9e1', // Best guess at 5-10 keywords?
      'e3aa9ccd-7bdc-46c9-b8fc-7f0d769ed76e', // Which keywords should we NOT target?
      '147978ce-7b7a-459b-af97-7f91b30d4df2', // What cities or towns do you want to be found in?
      '56397989-5d88-41d3-943f-c10aa7903c98', // Landing page URLs
      '4ba93546-871a-4967-bc7e-e828f8d7fbc1', // Calls to action / next steps for visitors?
    ],
  },
  {
    title: 'Anything Else',
    fieldIds: [
      'f9e0c099-78b7-48da-8c5f-752855144126', // Anything you do not want to mention or talk about?
      '44d666d7-f41d-4334-8754-f01e8838dcf5', // Anything else we should know?
    ],
  },
  {
    title: 'Access Checklist',
    fieldIds: [
      '1282f405-6ad0-4120-8313-5b9ada459389', // Website Admin
      'af1af199-49da-44d3-b5d2-e5d54f6f6c69', // Google Ads
      'a4441d13-cced-4ff7-84c8-1bc017326345', // Google Analytics
      'c2820c13-eed6-4a68-921e-c70b90d235a3', // Google Search Console
      '48b3d4a4-a27b-417e-aa49-19dc64a6c451', // Google Business Profile
      'd5f071d8-3a1a-4001-8bf4-a32536d25d9c', // Google Tag Manager
      '031359ae-66a7-4d60-8220-6c12bd05557c', // Facebook
      '6fa7b567-4010-478d-b628-4f0e59c44c19', // Instagram
    ],
  },
]

const PPC_FIELD_IDS = PPC_SECTIONS.flatMap((s) => s.fieldIds)

// Meta Ads Management intake -- same shape as PPC's, minus the Google
// Ads/Search Console/Business Profile/Tag Manager access items (not
// relevant to Meta), plus an extra "Your Company" question, and "top 3"
// competitors instead of "top 5" -- matching the actual WL META onboarding
// form fields 1:1. Several field ids below are literally the same as PPC's
// (ClickUp reuses a Custom Field across Lists in the same Folder when the
// name matches exactly) -- harmless, since the allow-list is what actually
// scopes which fields render on which form.
const META_ADS_LIST_ID = '901418998137' // Recurring Services > Meta Ads Management

const META_ADS_SECTIONS: FieldSection[] = [
  {
    title: 'Account Info',
    fieldIds: [
      '991c0ad2-2c3a-49cf-b0ce-0b659e58fa12', // Your Name
      'eb602b39-d957-45c5-863d-f09c58672048', // Your Company
      '90ed1917-d502-4a88-a2a3-3b6db82986a7', // The name of your Client Company
      '218cf45d-7ec2-4984-af38-4d595f5583d2', // Who is the contact person for this account?
      'e45f193c-26f1-4b40-b687-d8eb9420febf', // Email address for lead notifications
    ],
  },
  {
    title: 'Business Background',
    fieldIds: [
      '0b662f3d-79db-4b16-b3ed-2c0651bf91da', // How many years has the client been in business?
      'b0322111-ba6f-4593-ab4a-748afdf655e9', // Tell us about the business as if we had never heard of it
      '4d234b43-2ba1-4d4b-ab0e-443502c9728c', // What are the services you want to advertise?
      '741fa6b3-aab9-47da-b049-20b24da814d4', // Which of those services are the top 1-3 most profitable?
      '0321fa07-f378-4839-9891-857014475737', // What is the business specific value proposition?
      '38a3f02c-62ca-447f-8a35-a7c739a9e7d5', // Most distinguishing characteristics / what makes it stand out?
      '63db4bf2-5080-49f5-946c-6231580f52e6', // Do you have any awards or certifications?
    ],
  },
  {
    title: 'Customers & Competition',
    fieldIds: [
      'd107eaab-b33f-4d2e-a45c-8716d545b249', // Please describe your ideal customer profiles
      '2a378252-a5b0-47f9-b238-b249d3b59ab6', // What emotions/feelings do you want to create?
      '1639ccab-b5f1-4467-9023-b9456a2f4103', // Who are your top 3 competitors?
      '1006afdc-53c0-4340-8e3f-722e5a683bc4', // Do you offer any discounts?
      'a6cebe6f-bacf-4323-94c0-9bf0741ffa63', // Do you have any special offers or guarantees?
    ],
  },
  {
    title: 'Goals & Budget',
    fieldIds: [
      '30c88d8b-659d-4093-a013-8b76483730aa', // Current weekly leads/sales, and target?
      '858f26c4-3a20-459d-844b-248bf2e2b816', // How would you define success 3 months from now?
      'dfc13887-2e24-46ba-8050-7d8eea47792c', // What is the average monetary value of a new client?
      '0a61b680-cffe-4c6f-a3f3-578ae8f92172', // What is your target CPA?
      'aedfaf72-0775-44d6-8b21-e3a8917c2dfc', // What will be the monthly budget for the campaign?
    ],
  },
  {
    title: 'Campaign & Targeting',
    fieldIds: [
      'a79ce891-5809-4e48-aada-c9eb0fbd29b7', // Will the ads run on a schedule?
      'b33b669a-5ddd-4d70-88c8-d86d6684d9e1', // Best guess at 5-10 keywords?
      'e3aa9ccd-7bdc-46c9-b8fc-7f0d769ed76e', // Which keywords should we NOT target?
      '147978ce-7b7a-459b-af97-7f91b30d4df2', // What cities or towns do you want to be found in?
      '56397989-5d88-41d3-943f-c10aa7903c98', // Landing page URLs
      '4ba93546-871a-4967-bc7e-e828f8d7fbc1', // Calls to action / next steps for visitors?
    ],
  },
  {
    title: 'Anything Else',
    fieldIds: [
      'f9e0c099-78b7-48da-8c5f-752855144126', // Anything you do not want to mention or talk about?
      '44d666d7-f41d-4334-8754-f01e8838dcf5', // Anything else we should know?
    ],
  },
  {
    title: 'Access Checklist',
    fieldIds: [
      '1282f405-6ad0-4120-8313-5b9ada459389', // Website Admin
      'a4441d13-cced-4ff7-84c8-1bc017326345', // Google Analytics
      '031359ae-66a7-4d60-8220-6c12bd05557c', // Facebook
      '6fa7b567-4010-478d-b628-4f0e59c44c19', // Instagram
    ],
  },
]

const META_ADS_FIELD_IDS = META_ADS_SECTIONS.flatMap((s) => s.fieldIds)

// Every price id here must be a REAL, currently-active Stripe price -- this
// catalog (not just onboarding_url metadata) is what makes the post-checkout
// intake form + ClickUp task creation actually happen (see
// checkout/return/route.ts). Confirmed live (2026-08-20): the previous two
// PPC entries pointed at long-dead "(Test)" placeholder prices that no
// longer exist in the live catalog at all, so a real agency's real PPC
// signup silently fell through to the dashboard with no ClickUp task ever
// created, no error surfaced anywhere. Verify a price id is genuinely live
// (e.g. cross-check against a real subscriptions row, or the agency-facing
// plan picker) before adding it here.
const MANAGED_SERVICES_BASE: ManagedServiceDef[] = [
  {
    priceId: 'price_1RiIbAFMJ3Zn4Zd2G6YYzB0C',
    key: 'wl-ppc',
    label: 'White Label PPC',
    clientTaskName: 'White Label PPC — Monthly Management',
    internalListId: PPC_MANAGEMENT_LIST_ID,
    fieldIds: PPC_FIELD_IDS,
    sections: PPC_SECTIONS,
  },
  {
    priceId: 'price_1RiIbcFMJ3Zn4Zd22jvXqd2C',
    key: 'wl-ppc-digitac',
    label: 'White Label PPC (25% OFF - Digitac)',
    clientTaskName: 'White Label PPC — Monthly Management',
    internalListId: PPC_MANAGEMENT_LIST_ID,
    fieldIds: PPC_FIELD_IDS,
    sections: PPC_SECTIONS,
  },
  {
    priceId: 'price_1RPPhMFMJ3Zn4Zd2KtO46vRI',
    key: 'wl-ppc-pixan',
    label: 'White Label PPC (25% OFF - Pixan)',
    clientTaskName: 'White Label PPC — Monthly Management',
    internalListId: PPC_MANAGEMENT_LIST_ID,
    fieldIds: PPC_FIELD_IDS,
    sections: PPC_SECTIONS,
  },
  {
    // The $1,000/month copy of White Label PPC, first sold to Digitac.
    priceId: 'price_1UsUCzFMJ3Zn4Zd2GB54j2fE',
    key: 'wl-ppc-digitac-1000',
    label: 'White Label PPC (Digitac $1,000)',
    clientTaskName: 'White Label PPC — Monthly Management',
    trackIntakeBySubmission: true,
    internalListId: PPC_MANAGEMENT_LIST_ID,
    fieldIds: PPC_FIELD_IDS,
    sections: PPC_SECTIONS,
  },
  {
    priceId: 'price_1S7xx2FMJ3Zn4Zd2lrdjo9SK',
    key: 'wl-meta-ads',
    label: 'White Label Meta Ads',
    clientTaskName: 'White Label Meta Ads — Monthly Management',
    internalListId: META_ADS_LIST_ID,
    fieldIds: META_ADS_FIELD_IDS,
    sections: META_ADS_SECTIONS,
  },
]

export const MANAGED_SERVICES: ManagedServiceDef[] = MANAGED_SERVICES_BASE.map((s) => ({
  ...resolveService(s),
  priceId: envId(s.priceId),
}))

export function getManagedServiceByPriceId(priceId: string): ManagedServiceDef | undefined {
  return MANAGED_SERVICES.find((s) => s.priceId === priceId)
}

// A one-off project an agency pays for in dollars (a one-time Stripe price)
// instead of credits. Who can see it is set on the admin Products page
// (billing_visible / billing_agency). The agency pays first, then fills in the
// form, which creates the same linked pair of tasks as a credit project: the
// team's task in internalListId, the client's in their own list. The form's
// questions are the ClickUp fields of formListId.
export type PaidProjectDef = ServiceDef & {
  priceId: string
  formListId: string
}

const PAID_PROJECTS_BASE: PaidProjectDef[] = [
  {
    priceId: 'price_1UsUDxFMJ3Zn4Zd24MM2eRbD',
    key: 'ppc-account-setup-paid',
    label: 'PPC Account Set Up',
    internalListId: '901419012377', // One-Time Projects > PPC Account Set Up
    formListId: PPC_MANAGEMENT_LIST_ID,
    fieldIds: PPC_FIELD_IDS,
    sections: PPC_SECTIONS,
  },
]

export const PAID_PROJECTS: PaidProjectDef[] = PAID_PROJECTS_BASE.map((p) => ({
  ...resolveService(p),
  priceId: envId(p.priceId),
  formListId: envId(p.formListId),
}))

export function getPaidProjectByKey(key: string): PaidProjectDef | undefined {
  return PAID_PROJECTS.find((p) => p.key === key)
}
