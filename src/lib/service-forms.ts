// The intake questions for every service, kept in our own code.
//
// These used to be read live from ClickUp custom fields on each service's internal list. They are
// copied here once (read-only, 2026-12-18) so the platform no longer needs ClickUp to draw a form.
// The ids are the original ids on purpose: a draft someone saved before the move still lines up with
// the question it was answering. Which questions belong to which service, and how they are grouped,
// stays in service-catalog.ts (`fieldIds`, `sections`). These are what agencies see until the service
// has a published form from the builder (Admin > Forms); see forms-builtin.ts.
//
// One question per row: [id, question, type, options?]. Types are the ones the form already draws:
// text (long answer), short_text, email, number, date, checkbox, drop_down (pick one) and
// labels (pick several). Options are [id, name].

export type ServiceFieldOption = { id: string; name: string }
export type ServiceField = {
  id: string
  name: string
  type: string
  options: ServiceFieldOption[]
}

type Row = [id: string, name: string, type: string, options?: [id: string, name: string][]]

const ROWS: Row[] = [
  ['2b376e76-e730-4bb4-8090-fee40af9c582', 'Monthly Google Ads Spend', 'drop_down', [['207b815f-7851-4f16-99f7-cb1efe708c8a', 'Less than $1,000'], ['3a9a0e5f-7ea9-4dd5-b33b-21e87b66d35a', '$1,000 - $5,000'], ['b734ccb9-3a06-41ab-b5f3-91ee657c5931', '$5,000 - $15,000'], ['a00cb789-d48f-4139-ab94-830f063d82d2', '$15,000 - $50,000'], ['251c4986-dc65-4757-a38c-1e2ee2219411', '$50,000+']]],
  ['c7e47d37-d27a-4bc8-9f0b-56857099d5f9', 'Client Accounts Managed', 'drop_down', [['0abcebca-11b6-4cd0-ba5d-dd98ed1d1d9a', '1-3'], ['5a873971-85ff-4e2a-9695-1de25c66acbc', '4-10'], ['18f7ba37-7f1d-4e7a-bb6c-ea8e523c598b', '11-25'], ['41ce958a-42da-4056-95ac-493585e083ca', '25+']]],
  ['db4b6770-6f05-43a1-a3bc-1b4cf353308d', 'Access Granted for Audit?', 'drop_down', [['e214246b-7b2d-4683-b5ed-901e244d4a19', 'Yes, all access has been granted'], ['702028bf-45af-4e22-97df-e5118d5653dd', 'Partially, some has been granted'], ['fe028a23-3665-47ad-9e5e-96fe47d62907', 'Not yet, I will add access after submitting'], ['495cc07d-9379-4006-81c1-d636aed19ec1', 'I need help adding access']]],
  ['2ea64bc0-86f8-4a77-b072-12fd722acd53', 'Currently Outsourcing PPC?', 'labels', [['9d06f34a-5f27-4521-917e-d92b9a957043', 'Yes, a freelancer'], ['f10b090e-b99c-490e-8c63-0a34a66e953e', 'Yes, a sister agency'], ['f17510be-7fc6-4318-a5ff-79b1394b568f', 'No, handled in-house'], ['6c8c9e57-cfba-4a95-af37-ca6fdd238b79', 'No, currently offering PPC']]],
  ['a9358ca9-eca6-457d-931a-88e702d3ff35', 'Primary Goal with PPC Support', 'labels', [['c1e2d1a6-374a-42e0-bd23-fde458c73424', 'Improve performance for existing clients'], ['07d02d21-8329-45e7-b271-4acbe1039f16', 'Scale and add more clients'], ['495c681d-c246-4250-be4c-d14dbcf9cf24', 'Expand service offerings'], ['f24af01b-dfce-4f8f-aed8-86e77655c1bf', 'Reduce internal workload'], ['2ecd175b-41ac-43e5-bcc0-bbab7de1e691', 'Reduce costs'], ['913df964-1878-4b94-98e2-5a5cbe9942c9', 'Other']]],
  ['d9257a9b-5594-43b4-ae25-2f39e36fb2f2', 'Performance Issues', 'labels', [['7090c91e-8147-46f2-b34d-40a0dec2f080', 'Can\'t lower CPA'], ['82ae86fe-95cb-4279-bc5e-ea6d7a46f3f5', 'Not generating enough conversions'], ['0d5caa85-fda7-4d8c-943b-65d124d82df6', 'Conversion rate is low'], ['3841864f-573e-416f-b94f-71fd8abdfcee', 'ROAS is inconsistent or declining'], ['2d76f171-d113-48b2-9ca0-e66dec33f724', 'Spending budget without desired results'], ['53bfbbc0-f086-4300-b804-3e2b368e0094', 'Other']]],
  ['73013423-fa58-46c0-a8d9-6968fc44bd58', 'Targeting Issues', 'labels', [['60c34c3c-029d-4c74-88bb-66ee9abe959b', 'Poor keyword quality / irrelevant traffic'], ['96f01ff7-1b1a-4601-8231-2f0361055c11', 'Not enough negative keywords being added'], ['a3c90573-6532-48fc-84a1-7052545736be', 'Search terms not aligned with intent'], ['bb05137b-43d0-4c09-bb42-85bc3a72070e', 'Campaign targeting too broad'], ['7ef0f7aa-1351-448d-bffb-2e32666fea0b', 'Missing high-intent keyword opportunities'], ['82d2babd-b716-4dfa-a256-64183ef9c10e', 'Other']]],
  ['8a139a1c-ab07-4073-b13f-ef0ed5f19f72', 'Account Structure & Optimization Issues', 'labels', [['43da182e-c7b9-4fe4-bf92-63e8eaaf5548', 'Campaign structure is messy or outdated'], ['6937708c-5b68-44d4-9b06-cd94b613ef3c', 'Little to no ongoing optimization'], ['3880eabe-6b7c-4cac-90ba-7845c802f00f', 'Bids/budgets don\'t seem optimized'], ['342259ae-7f11-454d-a498-687c44d3c988', 'Ad/keyword testing strategy is unclear'], ['7a6d1996-7a59-492a-87bc-e76e77847d1d', 'Account hasn\'t been actively managed'], ['cfcb3292-a7b5-4cb0-afb3-c8b33956bb44', 'Other']]],
  ['a30177e8-bf72-4597-9fa4-06f4ce5e7036', 'Ads & Creative Issues', 'labels', [['0a8fe57c-bd85-4938-95cd-cb710c9e00bf', 'Ad copy feels outdated'], ['1b9c3cf9-c8a5-4dd0-915c-f656be4d0c2d', 'Ad copy feels generic'], ['758205c6-2271-4683-aca1-e1ce5a607d88', 'Not enough testing being done'], ['84fa68c5-d337-4ed8-8e66-d14bcacc4113', 'Extensions missing or underutilized'], ['231db7db-522a-446a-83a7-003352dbf712', 'Other']]],
  ['59cf995c-d56a-4aaa-bec2-8aa24e9536ba', 'Funnel Issues', 'labels', [['722eead2-8043-4a38-84b6-7e47569bb7c2', 'Landing pages not converting well'], ['8b178078-aa31-49e4-b958-c5787cdc2965', 'Ads not aligned with landing pages'], ['0c7886f1-c5f1-4564-bf67-18e38069f0cc', 'Poor user experience after click'], ['b80f95be-e719-46e9-bb77-825ee2c48608', 'No clear funnel or journey'], ['9846fcb9-1816-44de-9714-d53e632bd9f0', 'Other']]],
  ['d97add94-48b5-4a53-8cf0-3c59096f4f9a', 'Tracking Issues', 'labels', [['3bb1b551-80b6-43a1-98cc-6a0895f175ab', 'Conversion tracking may be inaccurate'], ['d4a07037-1c67-4d73-9cb3-60a3a9ec7966', 'Not tracking all key events'], ['9429f286-a58a-49f7-ba34-6524e6cc0b66', 'Unsure if strategy aligns with tracked results'], ['29129156-2eb9-4607-9e70-46674b163c63', 'Can\'t confidently attribute results'], ['2dfbc7af-1a01-4c5e-a849-ace3cad8a5e0', 'Other']]],
  ['d771944a-f9b2-4628-b726-87585d517f16', 'Management Issues', 'labels', [['eeae39b2-e228-436f-8fb6-2ac56ef6f0ef', 'Current freelancer/agency is unresponsive'], ['df59d055-24ca-49b8-930c-ee75fca04b61', 'Lack of communication or reporting'], ['f1b5dcee-0007-4ed3-927e-f3e44e17a76b', 'Not confident in current management'], ['a6c0cd4d-98b6-437a-83de-7c69b78ac433', 'Account feels neglected'], ['a3a9d1d2-f363-429e-8fa6-ec59a4446322', 'Other']]],
  ['0da31b43-7299-4c84-8218-ff618751525f', 'Google Ads Account to Audit', 'text'],
  ['a32fb8fb-05f4-4bab-8f12-a0527fc2d33d', 'Anything Important We Should Know?', 'text'],
  ['fc0c29f6-131c-4f84-8efb-5560097d95d0', 'Current Management Setup', 'text'],
  ['7b08cd29-5dd1-41c5-a604-5e2c9116bf87', 'What do you need?', 'text'],
  ['0307921a-2ac3-4c2d-b83c-1c839c11a29b', 'Where will the ads run?', 'labels', [['c8f50850-d286-47e5-82b8-c2ee65733545', 'Meta (Facebook / Instagram)'], ['eb5f1f0f-846c-44e9-aebd-76608799fa6c', 'TikTok'], ['c15ac593-719a-4a1e-9f0f-25e8a5d525f1', 'YouTube / Google'], ['b2e22e01-6278-475a-8773-da2800435111', 'LinkedIn'], ['3219bfc2-a183-445f-9158-3d555557d60d', 'Other']]],
  ['6227b44b-690e-45e5-b8d3-86261daf37c4', 'Where will the ads run?', 'labels', [['2c9952e2-3e4f-429f-ad0c-b3a0c181f4a3', 'Meta (Facebook / Instagram)'], ['0ac974eb-0b8d-4ada-a0e3-4b40833e8fe4', 'TikTok'], ['11dd88bd-51b8-4e00-abc0-dc2dcb618c39', 'YouTube / Google'], ['f60acb6c-28b3-4bb0-a1ac-bcb408829c18', 'LinkedIn'], ['a909d88a-1c2d-4269-a5cb-ad49becf309e', 'Other']]],
  ['7075dddc-f77f-41ac-9b2f-a320af678cc1', 'Where will the ads run?', 'labels', [['d7ac18c9-ae36-4cdb-aad2-937e463cf5db', 'Meta (Facebook / Instagram)'], ['848c83f0-57c5-4725-a0ad-f4c06bfadfde', 'TikTok'], ['6ecb1aad-a771-4288-84f1-17619f9e8c9c', 'YouTube / Google'], ['434e7d7d-761b-4921-86b4-bfad0977c44d', 'LinkedIn'], ['b8c5bd08-68ec-4748-ad2b-1f1ba0e6a754', 'Other']]],
  ['9369f88c-9e1d-47b7-af22-9061927aef8d', 'Brand assets (link to logo, fonts and colors, or tell us where to find them)', 'text'],
  ['4bd73c45-1c27-4c9f-a016-bb27ef92ede2', 'Ad copy and call to action (or tell us to write it)', 'text'],
  ['3d3be83f-2919-4c39-acc8-2580d69f2869', 'Examples you like (links or notes)', 'text'],
  ['48aa015f-41b0-460f-80f3-51265b6dc240', 'Needed by', 'date'],
  ['991c0ad2-2c3a-49cf-b0ce-0b659e58fa12', 'Your Name', 'text'],
  ['eb602b39-d957-45c5-863d-f09c58672048', 'Your Company', 'text'],
  ['90ed1917-d502-4a88-a2a3-3b6db82986a7', 'The name of your Client Company', 'text'],
  ['218cf45d-7ec2-4984-af38-4d595f5583d2', 'Who is the contact person for this account?', 'text'],
  ['e45f193c-26f1-4b40-b687-d8eb9420febf', 'Email address for lead notifications', 'email'],
  ['0b662f3d-79db-4b16-b3ed-2c0651bf91da', 'How many years has the client been in business?', 'text'],
  ['b0322111-ba6f-4593-ab4a-748afdf655e9', 'Please tell us about the business as if we had never heard of it before', 'text'],
  ['4d234b43-2ba1-4d4b-ab0e-443502c9728c', 'What are the services you want to advertise?', 'text'],
  ['741fa6b3-aab9-47da-b049-20b24da814d4', 'Which of those services are the top 1-3 most profitable?', 'text'],
  ['0321fa07-f378-4839-9891-857014475737', 'What is the business specific value proposition?', 'text'],
  ['38a3f02c-62ca-447f-8a35-a7c739a9e7d5', 'What are your most distinguishing characteristics / what makes your business stand out?', 'text'],
  ['63db4bf2-5080-49f5-946c-6231580f52e6', 'Do you have any awards or certifications?', 'text'],
  ['d107eaab-b33f-4d2e-a45c-8716d545b249', 'Please describe your ideal customer profiles', 'text'],
  ['2a378252-a5b0-47f9-b238-b249d3b59ab6', 'What emotions or feelings do you want to create with the advertising?', 'text'],
  ['6c0554e3-6f9f-4640-b148-e211022d38d4', 'Who are your top 5 competitors?', 'text'],
  ['1639ccab-b5f1-4467-9023-b9456a2f4103', 'Who are your top 3 competitors?', 'text'],
  ['1006afdc-53c0-4340-8e3f-722e5a683bc4', 'Do you offer any discounts (Military, Police, Fire Dept., Seasonal, etc)?', 'text'],
  ['a6cebe6f-bacf-4323-94c0-9bf0741ffa63', 'Do you have any special offers or guarantees?', 'text'],
  ['30c88d8b-659d-4093-a013-8b76483730aa', 'How many leads/sales are you currently receiving weekly, and what would you like to achieve?', 'text'],
  ['858f26c4-3a20-459d-844b-248bf2e2b816', 'How would you define success for this campaign three months from now?', 'text'],
  ['dfc13887-2e24-46ba-8050-7d8eea47792c', 'What is the average monetary value of a new client?', 'text'],
  ['0a61b680-cffe-4c6f-a3f3-578ae8f92172', 'What is your target CPA?', 'number'],
  ['aedfaf72-0775-44d6-8b21-e3a8917c2dfc', 'What will be the monthly budget for the campaign?', 'text'],
  ['a79ce891-5809-4e48-aada-c9eb0fbd29b7', 'Will the ads run on a schedule? If so, what days/times?', 'text'],
  ['b33b669a-5ddd-4d70-88c8-d86d6684d9e1', 'What is your best guess at 5-10 keywords you want to be found for?', 'text'],
  ['e3aa9ccd-7bdc-46c9-b8fc-7f0d769ed76e', 'Which keywords should we NOT target?', 'text'],
  ['147978ce-7b7a-459b-af97-7f91b30d4df2', 'What cities or towns do you want to be found in?', 'text'],
  ['56397989-5d88-41d3-943f-c10aa7903c98', 'What are the URLs for the landing pages that will be used?', 'text'],
  ['4ba93546-871a-4967-bc7e-e828f8d7fbc1', 'What calls to action or steps do you want visitors to take next?', 'text'],
  ['f9e0c099-78b7-48da-8c5f-752855144126', 'Is there anything you do not want to mention or talk about?', 'text'],
  ['44d666d7-f41d-4334-8754-f01e8838dcf5', 'Is there anything else you would like us to know before we get started?', 'text'],
  ['1282f405-6ad0-4120-8313-5b9ada459389', 'Website Admin access provided', 'checkbox'],
  ['af1af199-49da-44d3-b5d2-e5d54f6f6c69', 'Google Ads access provided', 'checkbox'],
  ['a4441d13-cced-4ff7-84c8-1bc017326345', 'Google Analytics access provided', 'checkbox'],
  ['c2820c13-eed6-4a68-921e-c70b90d235a3', 'Google Search Console access provided', 'checkbox'],
  ['48b3d4a4-a27b-417e-aa49-19dc64a6c451', 'Google Business Profile access provided', 'checkbox'],
  ['d5f071d8-3a1a-4001-8bf4-a32536d25d9c', 'Google Tag Manager access provided', 'checkbox'],
  ['031359ae-66a7-4d60-8220-6c12bd05557c', 'Facebook access provided', 'checkbox'],
  ['6fa7b567-4010-478d-b628-4f0e59c44c19', 'Instagram access provided', 'checkbox'],
]

const BY_ID = new Map<string, ServiceField>(
  ROWS.map(([id, name, type, options]) => [
    id,
    { id, name, type, options: (options ?? []).map(([oid, oname]) => ({ id: oid, name: oname })) },
  ])
)

// The questions for a service, in the order its catalog lists them. An id with no question is skipped.
export function getServiceFields(fieldIds: readonly string[]): ServiceField[] {
  return fieldIds.map((id) => BY_ID.get(id)).filter((f): f is ServiceField => Boolean(f))
}

export function getServiceField(id: string): ServiceField | undefined {
  return BY_ID.get(id)
}
