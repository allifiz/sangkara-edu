import {createContext,useContext} from 'react';
import type {PlanTier,SchoolLevel,SchoolStatus} from '../types/saas';
export type CreateSchoolFormPayload={name:string;slug:string;level:SchoolLevel;accreditation:string;address:string;phone:string;email:string;principalName:string;accentColor:string;planTier:PlanTier;studentQuota:number;status:SchoolStatus;adminFullName:string;adminEmail:string;};
export const SaasContext=createContext<any>(null);
export function useSaas(){const value=useContext(SaasContext);if(!value)throw new Error('SaasContext missing');return value;}
