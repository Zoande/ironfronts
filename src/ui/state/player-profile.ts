import type { CampaignProfileContext, PublicCountry } from '@ironfronts/protocol';
import type { DiplomacyRelation } from './store';

export interface PlayerProfileView {
  country: PublicCountry;
  campaign?: CampaignProfileContext;
  relation: DiplomacyRelation;
  own: boolean;
  fresh: boolean;
  military?: {
    landUnits: number;
    navalUnits: number;
    formations: number;
    condition: number | null;
    supply: number | null;
  };
}
