export interface CampaignOffer {
  rate: string | null;
  text: string;
}

export interface CampaignCode {
  code: string;
  note: string | null;
}

export interface CampaignFile {
  id: string;
  name: string;
  sizeBytes: number | null;
}

export interface CampaignPhone {
  label: string | null;
  value: string;
}

export interface CampaignItem {
  id: string;
  rewrite: string;
  rawTitle: string;
  brand: string;
  category: string;
  city: string | null;
  featured: boolean;
  startDate: string;
  endDate: string;
  rateSummary: string | null;
  rateInFile: boolean;
  cardSummary: string;
  eligibility: string;
  requirement: string;
  channel: string;
  offers: CampaignOffer[];
  codes: CampaignCode[];
  details: string[];
  files: CampaignFile[];
  phones: CampaignPhone[];
  address: string | null;
  website: string | null;
  portalUrl: string;
}

export interface CampaignListResponse {
  fetchedAt: string;
  campaigns: CampaignItem[];
}
