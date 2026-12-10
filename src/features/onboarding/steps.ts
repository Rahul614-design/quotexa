export const ONBOARDING_STEPS = [
  { n: 1, title: "Business details", short: "Business" },
  { n: 2, title: "Company logo", short: "Logo" },
  { n: 3, title: "Address and GST", short: "Address" },
  { n: 4, title: "Business category", short: "Category" },
  { n: 5, title: "Products", short: "Products" },
  { n: 6, title: "Invite your team", short: "Team" },
  { n: 7, title: "All set", short: "Finish" },
] as const;

export type OnboardingOrg = {
  id: string;
  name: string;
  legal_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  logo_url: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state_code: string | null;
  postal_code: string | null;
  gstin: string | null;
  pan: string | null;
  business_category: string | null;
  onboarding_step: number;
};
