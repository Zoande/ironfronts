import type { CampaignProfileContext, CommanderProfile, PublicCountry } from '@ironfronts/protocol';
import type { DiplomacyRelation } from './store';

export interface PlayerProfileView {
  country: PublicCountry;
  campaign?: CampaignProfileContext;
  relation: DiplomacyRelation;
  own: boolean;
  fresh: boolean;
  commander?: CommanderProfile | null;
  military?: {
    landUnits: number;
    navalUnits: number;
    formations: number;
    condition: number | null;
    supply: number | null;
  };
}
